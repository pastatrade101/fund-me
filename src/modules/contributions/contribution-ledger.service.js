const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { recordAuditLog } = require("../../services/audit.service");

async function resolveContributionWithEvent(contributionId, { requireCollecting = true } = {}) {
    const { data: contribution, error: contributionError } = await adminClient
        .from("contributions")
        .select("*")
        .eq("id", contributionId)
        .single();

    if (contributionError || !contribution) {
        throw new AppError(404, "CONTRIBUTION_NOT_FOUND", "Contribution record was not found.");
    }

    const { data: event, error: eventError } = await adminClient
        .from("events")
        .select("id, status")
        .eq("id", contribution.event_id)
        .single();

    if (eventError || !event) {
        throw new AppError(404, "EVENT_NOT_FOUND", "The parent contribution event was not found.");
    }

    if (requireCollecting && !["active", "collection"].includes(event.status)) {
        throw new AppError(400, "EVENT_NOT_COLLECTING", "Payments can only be recorded for active collection events.");
    }

    return { contribution, event };
}

async function resolveMemberContributionByEvent(eventId, memberId, { requireCollecting = true } = {}) {
    const { data: contribution, error: contributionError } = await adminClient
        .from("contributions")
        .select("*")
        .eq("event_id", eventId)
        .eq("member_id", memberId)
        .limit(1)
        .maybeSingle();

    if (contributionError) {
        throw new AppError(500, "CONTRIBUTION_FETCH_FAILED", "Unable to load the member contribution.", contributionError);
    }

    if (!contribution) {
        throw new AppError(404, "CONTRIBUTION_NOT_FOUND", "No contribution obligation was found for this event.");
    }

    const { data: event, error: eventError } = await adminClient
        .from("events")
        .select("id, status")
        .eq("id", contribution.event_id)
        .single();

    if (eventError || !event) {
        throw new AppError(404, "EVENT_NOT_FOUND", "The parent contribution event was not found.");
    }

    if (requireCollecting && !["active", "collection"].includes(event.status)) {
        throw new AppError(400, "EVENT_NOT_COLLECTING", "Payments can only be recorded for active collection events.");
    }

    return { contribution, event };
}

async function applyPayment(contribution, event, payload, actor, action) {
    const nextAmountPaid = Number(contribution.amount_paid || 0) + Number(payload.amount);
    const expectedAmount = Number(contribution.expected_amount || 0);
    const nextStatus = nextAmountPaid >= expectedAmount
        ? "paid"
        : nextAmountPaid > 0
            ? "partial"
            : "pending";

    const { data, error } = await adminClient
        .from("contributions")
        .update({
            amount_paid: nextAmountPaid,
            status: nextStatus,
            payment_method: payload.payment_method,
            payment_reference: payload.payment_reference || null,
            paid_at: new Date().toISOString()
        })
        .eq("id", contribution.id)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "CONTRIBUTION_PAYMENT_FAILED", "Unable to record contribution payment.", error);
    }

    if (event.status === "active") {
        await adminClient
            .from("events")
            .update({ status: "collection" })
            .eq("id", event.id);
    }

    if (action) {
        await recordAuditLog({
            userId: actor?.id || null,
            action,
            entity: "contributions",
            entityId: contribution.id,
            metadata: payload
        });
    }

    return data;
}

module.exports = {
    resolveContributionWithEvent,
    resolveMemberContributionByEvent,
    applyPayment
};
