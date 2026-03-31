const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { recordAuditLog } = require("../../services/audit.service");
const {
    resolveContributionWithEvent
} = require("./contribution-ledger.service");

function applyContributionFilters(builder, query, actor) {
    let next = builder;

    if (actor.roles.includes("member") && actor.member?.id) {
        next = next.eq("member_id", actor.member.id);
    } else if (query.member_id) {
        next = next.eq("member_id", query.member_id);
    }

    if (query.event_id) {
        next = next.eq("event_id", query.event_id);
    }

    if (query.status) {
        next = next.eq("status", query.status);
    }

    if (query.payment_method) {
        next = next.eq("payment_method", query.payment_method);
    }

    if (query.event_type) {
        next = next.eq("events.event_type", query.event_type);
    }

    return next;
}

async function listContributions(query, actor) {
    const page = query.page || 1;
    const pageSize = query.page_size || 20;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const listBuilder = applyContributionFilters(
        adminClient
        .from("contributions")
            .select("*, events!inner(id, title, event_type, deadline, status), members!inner(id, full_name, department, email)", { count: "exact" }),
        query,
        actor
    )
        .order("created_at", { ascending: false })
        .range(from, to);

    const summaryBuilder = applyContributionFilters(
        adminClient
            .from("contributions")
            .select("id, expected_amount, amount_paid, status, events!inner(event_type)"),
        query,
        actor
    );

    const [{ data, error, count }, { data: summaryRows, error: summaryError }] = await Promise.all([
        listBuilder,
        summaryBuilder
    ]);

    if (error) {
        throw new AppError(500, "CONTRIBUTIONS_FETCH_FAILED", "Unable to load contributions.", error);
    }

    if (summaryError) {
        throw new AppError(500, "CONTRIBUTIONS_SUMMARY_FETCH_FAILED", "Unable to load contribution ledger summary.", summaryError);
    }

    const normalizedSummaryRows = summaryRows || [];
    const collectedTotal = normalizedSummaryRows.reduce((sum, row) => sum + Number(row.amount_paid || 0), 0);
    const pendingTotal = normalizedSummaryRows.reduce((sum, row) => sum + Math.max(Number(row.expected_amount || 0) - Number(row.amount_paid || 0), 0), 0);
    const settledRows = normalizedSummaryRows.filter((row) => row.status === "paid" || row.status === "waived").length;
    const openRows = normalizedSummaryRows.filter((row) => Math.max(Number(row.expected_amount || 0) - Number(row.amount_paid || 0), 0) > 0).length;
    const settlementRate = normalizedSummaryRows.length
        ? Math.round((settledRows / normalizedSummaryRows.length) * 100)
        : 0;

    return {
        items: data || [],
        summary: {
            total_rows: normalizedSummaryRows.length,
            collected_total: collectedTotal,
            pending_total: pendingTotal,
            settled_rows: settledRows,
            open_rows: openRows,
            settlement_rate: settlementRate
        },
        pagination: {
            page,
            page_size: pageSize,
            total: count || 0
        }
    };
}

async function payContribution(payload, actor) {
    const contributionPaymentService = require("../contribution-payments/contribution-payments.service");
    return contributionPaymentService.initiateContributionPayment(payload, actor);
}

async function waiveContribution(contributionId, payload, actor) {
    const { event } = await resolveContributionWithEvent(contributionId);

    const { data, error } = await adminClient
        .from("contributions")
        .update({
            status: "waived",
            paid_at: new Date().toISOString()
        })
        .eq("id", contributionId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "CONTRIBUTION_WAIVE_FAILED", "Unable to waive contribution.", error);
    }

    if (event.status === "active") {
        await adminClient
            .from("events")
            .update({ status: "collection" })
            .eq("id", event.id);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "CONTRIBUTION_WAIVED",
        entity: "contributions",
        entityId: contributionId,
        metadata: { reason: payload.reason }
    });

    return data;
}

module.exports = {
    listContributions,
    payContribution,
    waiveContribution
};
