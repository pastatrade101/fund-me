const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { recordAuditLog } = require("../../services/audit.service");
const { deriveEligibilityRule, employmentTypeValues, normalizeEmploymentTypes } = require("./policy.constants");

function buildPolicyWritePayload(payload, currentPolicy = null) {
    const eligibleEmploymentTypes = payload.eligible_employment_types
        ? normalizeEmploymentTypes(payload.eligible_employment_types)
        : normalizeEmploymentTypes(currentPolicy?.eligible_employment_types || []);

    const eligibleFamily = payload.eligible_family
        ? Array.from(new Set(payload.eligible_family))
        : Array.from(new Set(currentPolicy?.eligible_family || ["member"]));

    return {
        name: payload.name ?? currentPolicy?.name,
        event_type: payload.event_type ?? currentPolicy?.event_type,
        amount: payload.amount ?? currentPolicy?.amount,
        eligible_employment_types: eligibleEmploymentTypes.length ? eligibleEmploymentTypes : employmentTypeValues,
        eligible_family: eligibleFamily.length ? eligibleFamily : ["member"],
        deadline_days: payload.deadline_days ?? currentPolicy?.deadline_days ?? 5,
        is_active: payload.is_active ?? currentPolicy?.is_active ?? true,
        eligibility_rule: deriveEligibilityRule(eligibleEmploymentTypes),
        department_scope: [],
        custom_rule_json: {}
    };
}

async function getPolicyUsageMap(policyIds) {
    if (!policyIds.length) {
        return new Map();
    }

    const { data, error } = await adminClient
        .from("events")
        .select("policy_id")
        .in("policy_id", policyIds);

    if (error) {
        throw new AppError(500, "POLICY_USAGE_FETCH_FAILED", "Unable to load policy usage.", error);
    }

    const usageMap = new Map();

    for (const row of data || []) {
        usageMap.set(row.policy_id, (usageMap.get(row.policy_id) || 0) + 1);
    }

    return usageMap;
}

function decoratePolicies(rows, usageMap) {
    return (rows || []).map((row) => {
        const usedEventCount = usageMap.get(row.id) || 0;
        return {
            ...row,
            used_event_count: usedEventCount,
            event_type_locked: usedEventCount > 0
        };
    });
}

async function listPolicies(query) {
    let builder = adminClient
        .from("contribution_policies")
        .select("*")
        .order("created_at", { ascending: false });

    if (query.search) {
        builder = builder.ilike("name", `%${query.search}%`);
    }

    if (query.event_type) {
        builder = builder.eq("event_type", query.event_type);
    }

    if (query.is_active) {
        builder = builder.eq("is_active", query.is_active === "true");
    }

    const { data, error } = await builder;

    if (error) {
        throw new AppError(500, "POLICIES_FETCH_FAILED", "Unable to load contribution policies.", error);
    }

    const usageMap = await getPolicyUsageMap((data || []).map((row) => row.id));

    return decoratePolicies(data || [], usageMap);
}

async function createPolicy(payload, actor) {
    const writePayload = buildPolicyWritePayload(payload);

    const { data: existing, error: existingError } = await adminClient
        .from("contribution_policies")
        .select("id")
        .ilike("name", writePayload.name)
        .limit(1);

    if (existingError) {
        throw new AppError(500, "POLICY_DUPLICATE_CHECK_FAILED", "Unable to validate policy uniqueness.", existingError);
    }

    if ((existing || []).length) {
        throw new AppError(409, "POLICY_ALREADY_EXISTS", "A policy with this name already exists.");
    }

    const { data, error } = await adminClient
        .from("contribution_policies")
        .insert({
            ...writePayload,
            created_by: actor.id
        })
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "POLICY_CREATE_FAILED", "Unable to create contribution policy.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "POLICY_CREATED",
        entity: "contribution_policies",
        entityId: data.id,
        metadata: {
            eligibility_rule: data.eligibility_rule,
            amount: data.amount,
            event_type: data.event_type
        }
    });

    return {
        ...data,
        used_event_count: 0,
        event_type_locked: false
    };
}

async function getPolicyById(policyId) {
    const { data, error } = await adminClient
        .from("contribution_policies")
        .select("*")
        .eq("id", policyId)
        .single();

    if (error || !data) {
        throw new AppError(404, "POLICY_NOT_FOUND", "Contribution policy was not found.", error);
    }

    const usageMap = await getPolicyUsageMap([policyId]);

    return decoratePolicies([data], usageMap)[0];
}

async function updatePolicy(policyId, payload, actor) {
    const currentPolicy = await getPolicyById(policyId);

    if (payload.event_type && payload.event_type !== currentPolicy.event_type && currentPolicy.event_type_locked) {
        throw new AppError(400, "POLICY_EVENT_TYPE_LOCKED", "Event type cannot be changed after the policy has been used.");
    }

    if (payload.name && payload.name.trim().toLowerCase() !== currentPolicy.name.trim().toLowerCase()) {
        const { data: existing, error: existingError } = await adminClient
            .from("contribution_policies")
            .select("id")
            .ilike("name", payload.name.trim())
            .neq("id", policyId)
            .limit(1);

        if (existingError) {
            throw new AppError(500, "POLICY_DUPLICATE_CHECK_FAILED", "Unable to validate policy uniqueness.", existingError);
        }

        if ((existing || []).length) {
            throw new AppError(409, "POLICY_ALREADY_EXISTS", "A policy with this name already exists.");
        }
    }

    const writePayload = buildPolicyWritePayload(payload, currentPolicy);

    const { data, error } = await adminClient
        .from("contribution_policies")
        .update(writePayload)
        .eq("id", policyId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "POLICY_UPDATE_FAILED", "Unable to update contribution policy.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "POLICY_UPDATED",
        entity: "contribution_policies",
        entityId: policyId,
        metadata: {
            amount: data.amount,
            deadline_days: data.deadline_days,
            event_type: data.event_type
        }
    });

    return {
        ...data,
        used_event_count: currentPolicy.used_event_count,
        event_type_locked: currentPolicy.event_type_locked
    };
}

async function deactivatePolicy(policyId, actor) {
    const currentPolicy = await getPolicyById(policyId);

    const { data, error } = await adminClient
        .from("contribution_policies")
        .update({
            is_active: false
        })
        .eq("id", policyId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "POLICY_DEACTIVATE_FAILED", "Unable to deactivate contribution policy.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "POLICY_DEACTIVATED",
        entity: "contribution_policies",
        entityId: policyId,
        metadata: {
            name: data.name
        }
    });

    return {
        ...data,
        used_event_count: currentPolicy.used_event_count,
        event_type_locked: currentPolicy.event_type_locked
    };
}

module.exports = {
    listPolicies,
    getPolicyById,
    createPolicy,
    updatePolicy,
    deactivatePolicy
};
