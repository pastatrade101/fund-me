const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { recordAuditLog } = require("../../services/audit.service");
const { normalizeEmploymentTypes } = require("../policies/policy.constants");

function isMissingTargetAmountColumn(error) {
    return (
        error?.code === "PGRST204" &&
        String(error.message || "").includes("target_amount")
    );
}

function toAmount(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : 0;
}

function applyCustomRuleFilters(builder, customRuleJson) {
    const rule = customRuleJson || {};
    let query = builder;

    if (Array.isArray(rule.departments) && rule.departments.length) {
        query = query.in("department", rule.departments);
    }

    if (Array.isArray(rule.employment_types) && rule.employment_types.length) {
        query = query.in("employment_type", rule.employment_types);
    }

    return query;
}

async function resolveEligibleMembers(policy, eventPayload) {
    let builder = adminClient
        .from("members")
        .select("id, full_name, department, employment_type, status, email, phone")
        .eq("status", "active");

    const allowedEmploymentTypes = normalizeEmploymentTypes(policy.eligible_employment_types || []);
    if (allowedEmploymentTypes.length) {
        builder = builder.in("employment_type", allowedEmploymentTypes);
    } else if (policy.eligibility_rule === "permanent_staff") {
        builder = builder.eq("employment_type", "permanent");
    }

    if (policy.eligibility_rule === "custom_rules") {
        builder = applyCustomRuleFilters(builder, policy.custom_rule_json);
    }

    const { data, error } = await builder;

    if (error) {
        throw new AppError(500, "ELIGIBLE_MEMBER_RESOLUTION_FAILED", "Unable to resolve eligible members.", error);
    }

    return data || [];
}

function ensureEventDeadlineIsFuture(deadline) {
    const eventDeadline = new Date(deadline);

    if (Number.isNaN(eventDeadline.getTime())) {
        throw new AppError(400, "EVENT_DEADLINE_INVALID", "Event deadline is invalid.");
    }

    if (eventDeadline.getTime() <= Date.now()) {
        throw new AppError(400, "EVENT_DEADLINE_PAST", "Event deadline must be in the future.");
    }
}

function validateFamilyEligibility(policy, payload) {
    const allowedRelations = Array.isArray(policy.eligible_family) && policy.eligible_family.length
        ? policy.eligible_family
        : ["member"];

    if (!allowedRelations.includes(payload.relationship_to_member)) {
        throw new AppError(400, "RELATIONSHIP_NOT_ALLOWED", "The selected relationship is not allowed by this policy.");
    }
}

async function resolveActivePolicy(policyId) {
    const { data: policy, error: policyError } = await adminClient
        .from("contribution_policies")
        .select("*")
        .eq("id", policyId)
        .eq("is_active", true)
        .single();

    if (policyError || !policy) {
        throw new AppError(404, "POLICY_NOT_FOUND", "Selected contribution policy does not exist or is inactive.");
    }

    return policy;
}

async function resolvePolicyById(policyId) {
    const { data: policy, error: policyError } = await adminClient
        .from("contribution_policies")
        .select("*")
        .eq("id", policyId)
        .single();

    if (policyError || !policy) {
        throw new AppError(404, "POLICY_NOT_FOUND", "Selected contribution policy does not exist.", policyError);
    }

    return policy;
}

async function resolveEventById(eventId) {
    const { data, error } = await adminClient
        .from("events")
        .select("*")
        .eq("id", eventId)
        .single();

    if (error || !data) {
        throw new AppError(404, "EVENT_NOT_FOUND", "Contribution event was not found.", error);
    }

    return data;
}

function buildPreviewResponse(policy, eligibleMembers, payload) {
    const contributionAmount = Number(policy.amount || 0);
    const targetAmount = Number(payload.target_amount || 0);
    return {
        policy: {
            id: policy.id,
            name: policy.name,
            event_type: policy.event_type,
            amount: contributionAmount,
            eligible_employment_types: policy.eligible_employment_types || [],
            eligible_family: policy.eligible_family || [],
            deadline_days: policy.deadline_days,
            is_active: policy.is_active
        },
        event: {
            title: payload.title,
            beneficiary_name: payload.beneficiary_name,
            relationship_to_member: payload.relationship_to_member,
            description: payload.description || "",
            target_amount: targetAmount,
            deadline: payload.deadline
        },
        preview: {
            total_members: eligibleMembers.length,
            eligible_members: eligibleMembers.length,
            target_amount: targetAmount,
            contribution_amount: contributionAmount,
            expected_total: contributionAmount * eligibleMembers.length
        },
        members: eligibleMembers.map((member) => ({
            member_id: member.id,
            full_name: member.full_name,
            department: member.department,
            contribution_amount: contributionAmount
        }))
    };
}

async function decorateEventDeleteAccess(rows) {
    const events = rows || [];
    const eventIds = events.map((row) => row.event_id).filter(Boolean);

    if (!eventIds.length) {
        return events;
    }

    const [{ data: contributions, error: contributionError }, { data: paymentOrders, error: paymentOrderError }] = await Promise.all([
        adminClient
            .from("contributions")
            .select("event_id, status, amount_paid")
            .in("event_id", eventIds),
        adminClient
            .from("contribution_payment_orders")
            .select("event_id, status, posted_amount")
            .in("event_id", eventIds)
    ]);

    if (contributionError) {
        throw new AppError(500, "EVENT_DELETE_ACCESS_FAILED", "Unable to evaluate event delete access.", contributionError);
    }

    if (paymentOrderError) {
        throw new AppError(500, "EVENT_DELETE_ACCESS_FAILED", "Unable to evaluate payment-order activity for event delete access.", paymentOrderError);
    }

    const contributionMap = new Map();
    const paymentOrderMap = new Map();

    for (const row of contributions || []) {
        const bucket = contributionMap.get(row.event_id) || [];
        bucket.push(row);
        contributionMap.set(row.event_id, bucket);
    }

    for (const row of paymentOrders || []) {
        const bucket = paymentOrderMap.get(row.event_id) || [];
        bucket.push(row);
        paymentOrderMap.set(row.event_id, bucket);
    }

    return events.map((event) => {
        const eventContributions = contributionMap.get(event.event_id) || [];
        const eventPaymentOrders = paymentOrderMap.get(event.event_id) || [];
        const hasSettledRows = eventContributions.some((row) => Number(row.amount_paid || 0) > 0 || ["paid", "partial", "waived"].includes(row.status));
        const hasActiveGatewayOrders = eventPaymentOrders.some((order) => Number(order.posted_amount || 0) > 0 || ["pending", "paid", "posted"].includes(order.status));

        return {
            ...event,
            can_delete: !["closed", "archived"].includes(event.status) && !hasSettledRows && !hasActiveGatewayOrders
        };
    });
}

async function listEvents(query, actor) {
    const page = query.page || 1;
    const pageSize = query.page_size || 20;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let builder = adminClient
        .from("event_summary_view")
        .select("*", { count: "exact" })
        .order("deadline", { ascending: false })
        .range(from, to);

    if (query.status) {
        builder = builder.eq("status", query.status);
    }

    if (query.event_type) {
        builder = builder.eq("event_type", query.event_type);
    }

    if (actor.roles.includes("member") && actor.member?.id) {
        const { data: memberContributions, error: contributionError } = await adminClient
            .from("contributions")
            .select("event_id")
            .eq("member_id", actor.member.id);

        if (contributionError) {
            throw new AppError(500, "MEMBER_EVENT_SCOPE_FAILED", "Unable to scope events to the current member.", contributionError);
        }

        const eventIds = [...new Set((memberContributions || []).map((row) => row.event_id).filter(Boolean))];

        if (!eventIds.length) {
            return {
                items: [],
                pagination: {
                    page,
                    page_size: pageSize,
                    total: 0
                }
            };
        }

        builder = builder.in("event_id", eventIds);
    }

    const { data, error, count } = await builder;

    if (error) {
        throw new AppError(500, "EVENTS_FETCH_FAILED", "Unable to load contribution events.", error);
    }

    const items = actor.roles.includes("fund_manager")
        ? await decorateEventDeleteAccess(data || [])
        : data || [];

    return {
        items,
        pagination: {
            page,
            page_size: pageSize,
            total: count || 0
        }
    };
}

async function previewEvent(payload) {
    ensureEventDeadlineIsFuture(payload.deadline);
    const policy = await resolveActivePolicy(payload.policy_id);
    validateFamilyEligibility(policy, payload);
    const eligibleMembers = await resolveEligibleMembers(policy, payload);

    if (!eligibleMembers.length) {
        throw new AppError(400, "NO_ELIGIBLE_MEMBERS", "No eligible members were found for this event.");
    }

    return buildPreviewResponse(policy, eligibleMembers, payload);
}

async function createEvent(payload, actor) {
    ensureEventDeadlineIsFuture(payload.deadline);
    const policy = await resolveActivePolicy(payload.policy_id);
    validateFamilyEligibility(policy, payload);

    const eligibleMembers = await resolveEligibleMembers(policy, payload);

    if (!eligibleMembers.length) {
        throw new AppError(400, "NO_ELIGIBLE_MEMBERS", "No eligible members were found for this event.");
    }

    const { data: event, error: eventError } = await adminClient
        .from("events")
        .insert({
            title: payload.title,
            description: payload.description || null,
            beneficiary_name: payload.beneficiary_name,
            relationship_to_member: payload.relationship_to_member,
            event_type: policy.event_type,
            policy_id: payload.policy_id,
            target_amount: payload.target_amount,
            deadline: payload.deadline,
            department_scope: [],
            created_by: actor.id,
            status: "active"
        })
        .select("*")
        .single();

    if (isMissingTargetAmountColumn(eventError)) {
        throw new AppError(
            500,
            "EVENT_SCHEMA_OUTDATED",
            "Database schema is missing events.target_amount. Apply 007_event_target_amount.sql before launching events with support targets.",
            eventError
        );
    }

    if (eventError || !event) {
        throw new AppError(500, "EVENT_CREATE_FAILED", "Unable to create contribution event.", eventError);
    }

    const contributionRows = eligibleMembers.map((member) => ({
        event_id: event.id,
        member_id: member.id,
        expected_amount: policy.amount,
        amount_paid: 0,
        status: "pending"
    }));

    const { error: contributionError } = await adminClient
        .from("contributions")
        .insert(contributionRows);

    if (contributionError) {
        throw new AppError(500, "CONTRIBUTION_GENERATION_FAILED", "Unable to create contribution ledger rows.", contributionError);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "EVENT_CREATED",
        entity: "events",
        entityId: event.id,
        metadata: {
            policy_id: policy.id,
            target_amount: Number(payload.target_amount || 0),
            contribution_amount: Number(policy.amount || 0),
            eligible_members: eligibleMembers.length,
            expected_total: Number(policy.amount) * eligibleMembers.length
        }
    });

    return {
        event,
        eligible_member_count: eligibleMembers.length,
        expected_total: Number(policy.amount) * eligibleMembers.length
    };
}

async function updateEvent(eventId, payload, actor) {
    const currentEvent = await resolveEventById(eventId);

    if (currentEvent.status === "closed" || currentEvent.status === "archived") {
        throw new AppError(400, "EVENT_EDIT_LOCKED", "Closed or archived contribution events cannot be edited.");
    }

    if (payload.deadline) {
        ensureEventDeadlineIsFuture(payload.deadline);
    }

    const policy = await resolvePolicyById(currentEvent.policy_id);
    validateFamilyEligibility(policy, {
        relationship_to_member: payload.relationship_to_member || currentEvent.relationship_to_member
    });

    const writePayload = {
        title: payload.title ?? currentEvent.title,
        description: payload.description !== undefined ? (payload.description || null) : currentEvent.description,
        beneficiary_name: payload.beneficiary_name ?? currentEvent.beneficiary_name,
        relationship_to_member: payload.relationship_to_member ?? currentEvent.relationship_to_member,
        target_amount: payload.target_amount ?? currentEvent.target_amount,
        deadline: payload.deadline ?? currentEvent.deadline
    };

    const { data, error } = await adminClient
        .from("events")
        .update(writePayload)
        .eq("id", eventId)
        .select("*")
        .single();

    if (isMissingTargetAmountColumn(error)) {
        throw new AppError(
            500,
            "EVENT_SCHEMA_OUTDATED",
            "Database schema is missing events.target_amount. Apply 007_event_target_amount.sql before editing events with support targets.",
            error
        );
    }

    if (error || !data) {
        throw new AppError(500, "EVENT_UPDATE_FAILED", "Unable to update contribution event.", error);
    }

    const { data: summary } = await adminClient
        .from("event_summary_view")
        .select("*")
        .eq("event_id", eventId)
        .single();

    await recordAuditLog({
        userId: actor.id,
        action: "EVENT_UPDATED",
        entity: "events",
        entityId: eventId,
        metadata: {
            title: data.title,
            beneficiary_name: data.beneficiary_name,
            relationship_to_member: data.relationship_to_member,
            target_amount: data.target_amount || 0,
            deadline: data.deadline
        }
    });

    return {
        event: data,
        summary: summary || null
    };
}

async function getEventDetail(eventId, actor) {
    if (actor.roles.includes("member") && actor.member?.id) {
        const { data: contribution, error: contributionError } = await adminClient
            .from("contributions")
            .select("id")
            .eq("event_id", eventId)
            .eq("member_id", actor.member.id)
            .limit(1)
            .maybeSingle();

        if (contributionError) {
            throw new AppError(500, "EVENT_MEMBER_SCOPE_FAILED", "Unable to validate access to this event.", contributionError);
        }

        if (!contribution) {
            throw new AppError(404, "EVENT_NOT_FOUND", "Contribution event was not found.");
        }
    }

    const [{ data: event, error: eventError }, { data: summary, error: summaryError }] = await Promise.all([
        adminClient
            .from("events")
            .select("*, contribution_policies(*)")
            .eq("id", eventId)
            .single(),
        adminClient
            .from("event_summary_view")
            .select("*")
            .eq("event_id", eventId)
            .single()
    ]);

    if (eventError || !event) {
        throw new AppError(404, "EVENT_NOT_FOUND", "Contribution event was not found.", eventError);
    }

    if (summaryError || !summary) {
        throw new AppError(500, "EVENT_SUMMARY_MISSING", "Unable to load event summary.", summaryError);
    }

    return {
        event,
        summary
    };
}

async function buildEventFinanceSummary(eventId) {
    await resolveEventById(eventId);

    const { data, error } = await adminClient
        .from("contribution_payment_orders")
        .select("contribution_id, gross_amount, platform_fee, gateway_fee, posted_amount, status")
        .eq("event_id", eventId);

    if (error) {
        throw new AppError(500, "EVENT_FINANCIAL_SUMMARY_FETCH_FAILED", "Unable to load event financial summary.", error);
    }

    const settledOrders = (data || []).filter((row) => row.status === "posted" || toAmount(row.posted_amount) > 0);
    const contributorIds = new Set(
        settledOrders
            .filter((row) => row.contribution_id)
            .map((row) => row.contribution_id)
    );

    return {
        event_id: eventId,
        total_contributions: settledOrders.reduce((sum, row) => sum + toAmount(row.posted_amount), 0),
        platform_fees: settledOrders.reduce((sum, row) => sum + toAmount(row.platform_fee), 0),
        gateway_fees: settledOrders.reduce((sum, row) => sum + toAmount(row.gateway_fee), 0),
        net_event_balance: settledOrders.reduce((sum, row) => sum + toAmount(row.posted_amount), 0),
        contributors_count: contributorIds.size
    };
}

async function getEventFinance(eventId) {
    return buildEventFinanceSummary(eventId);
}

async function getEventFinancialSummary(eventId) {
    return buildEventFinanceSummary(eventId);
}

async function getEventContributions(eventId) {
    const { data, error } = await adminClient
        .from("contributions")
        .select("*, members(id, full_name, department, phone, email)")
        .eq("event_id", eventId)
        .order("created_at", { ascending: true });

    if (error) {
        throw new AppError(500, "EVENT_CONTRIBUTIONS_FETCH_FAILED", "Unable to load event contributions.", error);
    }

    return data || [];
}

async function deleteEvent(eventId, actor) {
    const currentEvent = await resolveEventById(eventId);

    if (currentEvent.status === "closed" || currentEvent.status === "archived") {
        throw new AppError(400, "EVENT_DELETE_BLOCKED", "Closed or archived contribution events cannot be deleted.");
    }

    const [{ data: contributions, error: contributionError }, { data: paymentOrders, error: paymentOrderError }] = await Promise.all([
        adminClient
            .from("contributions")
            .select("id, status, amount_paid")
            .eq("event_id", eventId),
        adminClient
            .from("contribution_payment_orders")
            .select("id, status, posted_amount")
            .eq("event_id", eventId)
    ]);

    if (contributionError) {
        throw new AppError(500, "EVENT_DELETE_CHECK_FAILED", "Unable to validate contribution rows before deleting this event.", contributionError);
    }

    if (paymentOrderError) {
        throw new AppError(500, "EVENT_DELETE_CHECK_FAILED", "Unable to validate payment orders before deleting this event.", paymentOrderError);
    }

    const contributionRows = contributions || [];
    const gatewayOrders = paymentOrders || [];

    const hasSettledRows = contributionRows.some((row) => Number(row.amount_paid || 0) > 0 || ["paid", "partial", "waived"].includes(row.status));
    const hasActiveGatewayOrders = gatewayOrders.some((order) => Number(order.posted_amount || 0) > 0 || ["pending", "paid", "posted"].includes(order.status));

    if (hasSettledRows || hasActiveGatewayOrders) {
        throw new AppError(
            400,
            "EVENT_DELETE_BLOCKED",
            "This event already has collection activity or payment orders. Only events that have not started collection can be deleted."
        );
    }

    const { data, error } = await adminClient
        .from("events")
        .delete()
        .eq("id", eventId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "EVENT_DELETE_FAILED", "Unable to delete contribution event.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "EVENT_DELETED",
        entity: "events",
        entityId: eventId,
        metadata: {
            title: currentEvent.title,
            status: currentEvent.status,
            deleted_contribution_rows: contributionRows.length,
            deleted_payment_orders: gatewayOrders.length
        }
    });

    return {
        id: eventId,
        deleted: true
    };
}

async function closeEvent(eventId, actor) {
    const { data, error } = await adminClient
        .from("events")
        .update({
            status: "closed"
        })
        .eq("id", eventId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "EVENT_CLOSE_FAILED", "Unable to close event.", error);
    }

    const { data: summary } = await adminClient
        .from("event_summary_view")
        .select("*")
        .eq("event_id", eventId)
        .single();

    await recordAuditLog({
        userId: actor.id,
        action: "EVENT_CLOSED",
        entity: "events",
        entityId: eventId,
        metadata: {
            target_amount: summary?.target_amount || data.target_amount || 0,
            expected_total: summary?.expected_total || 0,
            collected_total: summary?.collected_total || 0,
            pending_members: summary?.pending_members || 0
        }
    });

    return {
        event: data,
        summary: summary || null
    };
}

module.exports = {
    listEvents,
    previewEvent,
    createEvent,
    updateEvent,
    getEventDetail,
    getEventFinance,
    getEventFinancialSummary,
    getEventContributions,
    deleteEvent,
    closeEvent
};
