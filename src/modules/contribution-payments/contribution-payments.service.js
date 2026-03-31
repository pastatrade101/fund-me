const crypto = require("crypto");

const { adminClient } = require("../../config/supabase");
const env = require("../../config/env");
const { recordAuditLog } = require("../../services/audit.service");
const {
    calculateContributionPaymentAmounts,
    getActivePaymentFeeSettings
} = require("../../services/platform-fee.service");
const {
    normalizePhoneForSnippe,
    createPaymentIntent,
    getPaymentStatus,
    verifyWebhookSignature,
    normalizeWebhookStatus
} = require("../../services/snippe.service");
const AppError = require("../../utils/app-error");
const {
    resolveMemberContributionByEvent,
    resolveContributionWithEvent,
    applyPayment
} = require("../contributions/contribution-ledger.service");

function toAmount(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : 0;
}

function buildOrderResponse(order, contribution) {
    const expectedAmount = toAmount(contribution?.expected_amount);
    const amountPaid = toAmount(contribution?.amount_paid);
    const grossAmount = toAmount(order.gross_amount || order.amount);
    const platformFee = toAmount(order.platform_fee);
    const gatewayFee = toAmount(order.gateway_fee);
    const netAmount = toAmount(order.net_amount || order.amount);

    return {
        order_id: order.id,
        contribution_id: order.contribution_id,
        event_id: order.event_id,
        member_id: order.member_id,
        status: order.status,
        amount: grossAmount,
        contribution_amount: netAmount,
        platform_fee: platformFee,
        gateway_fee: gatewayFee,
        gross_amount: grossAmount,
        net_amount: netAmount,
        total_to_pay: grossAmount,
        posted_amount: toAmount(order.posted_amount),
        currency: order.currency,
        payment_method: order.payment_method,
        phone: order.phone,
        gateway: order.gateway,
        gateway_reference: order.provider_ref,
        external_id: order.external_id,
        expires_at: order.expires_at,
        initiated_at: order.initiated_at,
        paid_at: order.paid_at,
        posted_at: order.posted_at,
        failed_at: order.failed_at,
        expired_at: order.expired_at,
        error_message: order.error_message,
        contribution_status: contribution?.status || null,
        amount_paid: amountPaid,
        outstanding_amount: Math.max(expectedAmount - amountPaid, 0)
    };
}

async function fetchContributionRow(contributionId) {
    const { data, error } = await adminClient
        .from("contributions")
        .select("id, event_id, member_id, expected_amount, amount_paid, status, paid_at")
        .eq("id", contributionId)
        .single();

    if (error || !data) {
        throw new AppError(404, "CONTRIBUTION_NOT_FOUND", "Contribution record was not found.", error);
    }

    return data;
}

async function loadPaymentOrderById(orderId) {
    const { data, error } = await adminClient
        .from("contribution_payment_orders")
        .select("*")
        .eq("id", orderId)
        .single();

    if (error || !data) {
        throw new AppError(404, "CONTRIBUTION_PAYMENT_ORDER_NOT_FOUND", "Contribution payment order was not found.", error);
    }

    return data;
}

async function updatePaymentOrder(orderId, patch) {
    const { data, error } = await adminClient
        .from("contribution_payment_orders")
        .update({
            ...patch,
            updated_at: new Date().toISOString()
        })
        .eq("id", orderId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "CONTRIBUTION_PAYMENT_ORDER_UPDATE_FAILED", "Unable to update contribution payment order.", error);
    }

    return data;
}

async function storeWebhookEvent(eventId, eventType, payload) {
    const { data, error } = await adminClient
        .from("webhook_events")
        .insert({
            event_id: eventId,
            event_type: eventType,
            payload,
            processed_at: new Date().toISOString()
        })
        .select("event_id")
        .maybeSingle();

    if (!error) {
        return { stored: true, event: data };
    }

    if (error.code === "23505") {
        return { stored: false, event: { event_id: eventId } };
    }

    throw new AppError(500, "WEBHOOK_EVENT_STORE_FAILED", "Unable to persist Snippe webhook event.", error);
}

async function findPendingOrderForContribution(contributionId) {
    const { data, error } = await adminClient
        .from("contribution_payment_orders")
        .select("*")
        .eq("contribution_id", contributionId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

    if (error) {
        throw new AppError(500, "CONTRIBUTION_PAYMENT_ORDER_LOOKUP_FAILED", "Unable to load existing payment orders.", error);
    }

    return data || null;
}

async function findLatestOrderForContribution(contributionId) {
    const { data, error } = await adminClient
        .from("contribution_payment_orders")
        .select("*")
        .eq("contribution_id", contributionId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

    if (error) {
        throw new AppError(500, "CONTRIBUTION_PAYMENT_ORDER_LOOKUP_FAILED", "Unable to load the latest payment order.", error);
    }

    return data || null;
}

async function resolveOrderAccess(orderId, actor) {
    const order = await loadPaymentOrderById(orderId);

    if (actor.roles.includes("member")) {
        if (!actor.member?.id || order.member_id !== actor.member.id) {
            throw new AppError(403, "CONTRIBUTION_PAYMENT_ORDER_FORBIDDEN", "You do not have permission to view this payment order.");
        }
    }

    return order;
}

async function postContributionPaymentOrder(order, source) {
    const { contribution, event } = await resolveContributionWithEvent(order.contribution_id);
    const outstandingAmount = Math.max(toAmount(contribution.expected_amount) - toAmount(contribution.amount_paid), 0);
    const netAmount = toAmount(order.net_amount || order.amount);
    const amountToPost = Math.min(netAmount, outstandingAmount);

    if (amountToPost > 0) {
        await applyPayment(
            contribution,
            event,
            {
                amount: amountToPost,
                payment_method: "mobile_money",
                payment_reference: order.provider_ref || order.external_id
            },
            { id: order.created_by_user_id || null },
            "CONTRIBUTION_PAYMENT_POSTED_VIA_SNIPPE"
        );
    }

    const updatedOrder = await updatePaymentOrder(order.id, {
        status: "posted",
        posted_at: new Date().toISOString(),
        posted_amount: amountToPost,
        error_message: amountToPost < netAmount
            ? "Gateway payment was received after the contribution balance changed. Only the outstanding balance was posted."
            : null
    });

    await recordAuditLog({
        userId: order.created_by_user_id || null,
        action: "CONTRIBUTION_PAYMENT_ORDER_POSTED",
        entity: "contribution_payment_orders",
        entityId: order.id,
        metadata: {
            source,
            contribution_id: order.contribution_id,
            provider_ref: order.provider_ref,
            gross_amount: toAmount(order.gross_amount || order.amount),
            net_amount: netAmount,
            platform_fee: toAmount(order.platform_fee),
            gateway_fee: toAmount(order.gateway_fee),
            posted_amount: amountToPost
        }
    });

    return updatedOrder;
}

async function markOrderFailed(order, { status, message, payload, providerRef, completedAt, expiresAt }) {
    if (order.status === "posted" || order.status === "paid") {
        return updatePaymentOrder(order.id, {
            latest_callback_payload: payload || order.latest_callback_payload,
            provider_ref: providerRef || order.provider_ref,
            expires_at: expiresAt || order.expires_at
        });
    }

    return updatePaymentOrder(order.id, {
        status,
        latest_callback_payload: payload || order.latest_callback_payload,
        provider_ref: providerRef || order.provider_ref,
        failed_at: status === "failed" ? (completedAt || new Date().toISOString()) : order.failed_at,
        expired_at: status === "expired" ? (expiresAt || completedAt || new Date().toISOString()) : order.expired_at,
        expires_at: expiresAt || order.expires_at,
        error_message: message || order.error_message,
        error_code: status === "expired" ? "SNIPPE_PAYMENT_EXPIRED" : "SNIPPE_PAYMENT_FAILED"
    });
}

async function markOrderCompleted(order, { payload, providerRef, completedAt, expiresAt }) {
    let updatedOrder = await updatePaymentOrder(order.id, {
        status: order.status === "posted" ? "posted" : "paid",
        latest_callback_payload: payload || order.latest_callback_payload,
        provider_ref: providerRef || order.provider_ref,
        paid_at: completedAt || order.paid_at || new Date().toISOString(),
        expires_at: expiresAt || order.expires_at,
        error_code: null,
        error_message: null
    });

    if (updatedOrder.status === "paid") {
        updatedOrder = await postContributionPaymentOrder(updatedOrder, "snippe");
    }

    return updatedOrder;
}

async function reconcilePendingOrder(order) {
    let currentOrder = order;
    const now = Date.now();

    if (currentOrder.status !== "pending") {
        return currentOrder;
    }

    if (currentOrder.provider_ref) {
        const gatewayStatus = await getPaymentStatus(currentOrder.provider_ref);
        if (!gatewayStatus.found) {
            return currentOrder;
        }

        if (gatewayStatus.status === "success" || gatewayStatus.status === "successful" || gatewayStatus.status === "completed" || gatewayStatus.status === "paid") {
            return markOrderCompleted(currentOrder, {
                payload: gatewayStatus.responsePayload,
                providerRef: gatewayStatus.providerRef,
                completedAt: gatewayStatus.completedAt,
                expiresAt: gatewayStatus.expiresAt
            });
        }

        if (["failed", "declined", "rejected", "cancelled", "canceled"].includes(gatewayStatus.status)) {
            return markOrderFailed(currentOrder, {
                status: "failed",
                message: gatewayStatus.responsePayload?.data?.failure_reason || gatewayStatus.responsePayload?.message || "The mobile money payment failed.",
                payload: gatewayStatus.responsePayload,
                providerRef: gatewayStatus.providerRef,
                completedAt: gatewayStatus.completedAt,
                expiresAt: gatewayStatus.expiresAt
            });
        }

        if (gatewayStatus.status === "expired") {
            return markOrderFailed(currentOrder, {
                status: "expired",
                message: gatewayStatus.responsePayload?.data?.failure_reason || "The mobile money session expired.",
                payload: gatewayStatus.responsePayload,
                providerRef: gatewayStatus.providerRef,
                completedAt: gatewayStatus.completedAt,
                expiresAt: gatewayStatus.expiresAt
            });
        }

        if (gatewayStatus.expiresAt && gatewayStatus.expiresAt !== currentOrder.expires_at) {
            currentOrder = await updatePaymentOrder(currentOrder.id, {
                expires_at: gatewayStatus.expiresAt
            });
        }

        if (gatewayStatus.status === "pending" && gatewayStatus.expiresAt && Date.parse(gatewayStatus.expiresAt) <= now) {
            return markOrderFailed(currentOrder, {
                status: "expired",
                message: "The mobile money session expired.",
                payload: gatewayStatus.responsePayload,
                providerRef: gatewayStatus.providerRef,
                expiresAt: gatewayStatus.expiresAt
            });
        }
    }

    if (currentOrder.expires_at && Date.parse(currentOrder.expires_at) <= now) {
        return markOrderFailed(currentOrder, {
            status: "expired",
            message: "The mobile money session expired.",
            expiresAt: currentOrder.expires_at
        });
    }

    return currentOrder;
}

async function initiateContributionPayment(payload, actor) {
    if (!actor.member?.id) {
        throw new AppError(403, "MEMBER_PROFILE_REQUIRED", "Only members can initiate personal contribution payments.");
    }

    if (payload.payment_method !== "mobile_money") {
        throw new AppError(400, "MEMBER_PAYMENT_METHOD_NOT_ALLOWED", "Member self-service payments currently support only mobile money.");
    }

    const { contribution } = await resolveMemberContributionByEvent(payload.event_id, actor.member.id);
    const outstandingAmount = Math.max(toAmount(contribution.expected_amount) - toAmount(contribution.amount_paid), 0);

    if (contribution.status === "waived") {
        throw new AppError(400, "CONTRIBUTION_WAIVED", "This contribution has already been waived.");
    }

    if (outstandingAmount <= 0) {
        throw new AppError(400, "CONTRIBUTION_ALREADY_SETTLED", "This contribution has already been fully settled.");
    }

    const pendingOrder = await findPendingOrderForContribution(contribution.id);
    if (pendingOrder) {
        const reconciledOrder = await reconcilePendingOrder(pendingOrder);
        const freshContribution = await fetchContributionRow(contribution.id);
        return buildOrderResponse(reconciledOrder, freshContribution);
    }

    const phone = normalizePhoneForSnippe(payload.phone || actor.member.phone || "");
    if (!phone || phone.length < 12) {
        throw new AppError(400, "PHONE_INVALID", "A valid Tanzania mobile number is required to start mobile money payment.");
    }

    const feeSettings = await getActivePaymentFeeSettings();
    const feeBreakdown = calculateContributionPaymentAmounts(outstandingAmount, feeSettings);

    if (!feeBreakdown.minimum_amount_met) {
        throw new AppError(400, "CONTRIBUTION_BELOW_MINIMUM", feeBreakdown.minimum_amount_message);
    }

    const externalId = `fundme_contrib_${crypto.randomUUID()}`;
    const { data: order, error: orderError } = await adminClient
        .from("contribution_payment_orders")
        .insert({
            contribution_id: contribution.id,
            member_id: contribution.member_id,
            event_id: contribution.event_id,
            amount: feeBreakdown.gross_amount,
            gross_amount: feeBreakdown.gross_amount,
            platform_fee: feeBreakdown.platform_fee,
            gateway_fee: feeBreakdown.gateway_fee,
            net_amount: feeBreakdown.net_amount,
            currency: env.snippeCurrency,
            payment_method: "mobile_money",
            gateway: "snippe",
            status: "pending",
            phone,
            external_id: externalId,
            created_by_user_id: actor.id
        })
        .select("*")
        .single();

    if (orderError || !order) {
        throw new AppError(500, "CONTRIBUTION_PAYMENT_ORDER_CREATE_FAILED", "Unable to create contribution payment order.", orderError);
    }

    try {
        await recordAuditLog({
            userId: actor.id,
            action: "platform_fee_applied",
            entity: "contribution_payment_orders",
            entityId: order.id,
            metadata: {
                contribution_id: contribution.id,
                fee: feeBreakdown.platform_fee,
                gateway_fee: feeBreakdown.gateway_fee,
                gross_amount: feeBreakdown.gross_amount
            }
        });

        const intent = await createPaymentIntent({
            amount: feeBreakdown.gross_amount,
            currency: env.snippeCurrency,
            externalId,
            accountNumber: phone,
            customer: {
                name: actor.member.full_name,
                email: actor.member.email
            },
            metadata: {
                order_id: order.id,
                contribution_id: contribution.id,
                event_id: contribution.event_id,
                member_id: contribution.member_id,
                purpose: "contribution_payment",
                source: "fund_me_member_portal",
                contribution_amount: feeBreakdown.contribution_amount,
                platform_fee: feeBreakdown.platform_fee,
                gateway_fee: feeBreakdown.gateway_fee,
                gross_amount: feeBreakdown.gross_amount
            },
            idempotencyKey: order.id
        });

        const updatedOrder = await updatePaymentOrder(order.id, {
            provider_ref: intent.providerRef,
            request_payload: intent.requestPayload,
            response_payload: intent.responsePayload,
            expires_at: intent.expiresAt
        });

        await recordAuditLog({
            userId: actor.id,
            action: "CONTRIBUTION_PAYMENT_INITIATED",
            entity: "contribution_payment_orders",
            entityId: updatedOrder.id,
            metadata: {
                event_id: contribution.event_id,
                contribution_id: contribution.id,
                gateway_reference: updatedOrder.provider_ref,
                contribution_amount: feeBreakdown.contribution_amount,
                platform_fee: feeBreakdown.platform_fee,
                gateway_fee: feeBreakdown.gateway_fee,
                gross_amount: feeBreakdown.gross_amount
            }
        });

        return buildOrderResponse(updatedOrder, contribution);
    } catch (error) {
        await updatePaymentOrder(order.id, {
            status: "failed",
            failed_at: new Date().toISOString(),
            error_code: error.code || "SNIPPE_PAYMENT_FAILED",
            error_message: error.message || "Unable to initiate Snippe payment."
        }).catch(() => null);

        throw error;
    }
}

async function getLatestContributionPaymentOrder(eventId, actor) {
    if (!actor.member?.id) {
        throw new AppError(403, "MEMBER_PROFILE_REQUIRED", "Only members can view personal payment orders.");
    }

    const { contribution } = await resolveMemberContributionByEvent(eventId, actor.member.id, { requireCollecting: false });
    const order = await findLatestOrderForContribution(contribution.id);

    if (!order) {
        return null;
    }

    const reconciledOrder = await reconcilePendingOrder(order);
    const freshContribution = await fetchContributionRow(contribution.id);
    return buildOrderResponse(reconciledOrder, freshContribution);
}

async function getContributionPaymentOrderStatus(orderId, actor) {
    const order = await resolveOrderAccess(orderId, actor);
    const reconciledOrder = await reconcilePendingOrder(order);
    const contribution = await fetchContributionRow(reconciledOrder.contribution_id);

    return buildOrderResponse(reconciledOrder, contribution);
}

function extractWebhookEvent(body, headers) {
    const normalized = normalizeWebhookStatus(body, headers);
    const data = body?.data && typeof body.data === "object" ? body.data : {};
    const metadata = data?.metadata && typeof data.metadata === "object" ? data.metadata : {};
    const timestamp = String(headers["x-webhook-timestamp"] || headers["X-Webhook-Timestamp"] || "").trim();
    const eventType = normalized.eventType || String(headers["x-webhook-event"] || headers["X-Webhook-Event"] || body?.type || "").trim();

    return {
        eventId: body?.id
            ? String(body.id)
            : `snippe:${eventType}:${String(data?.reference || metadata?.order_id || "unknown")}::${timestamp || "notimestamp"}`,
        eventType,
        normalizedStatus: normalized.status,
        providerRef: normalized.providerRef || (data?.reference ? String(data.reference) : null),
        externalReference: normalized.externalReference || (data?.external_reference ? String(data.external_reference) : null),
        amountValue: data?.amount?.value === undefined ? null : Number(data.amount.value),
        amountCurrency: data?.amount?.currency ? String(data.amount.currency).trim().toUpperCase() : null,
        metadata,
        failureReason: normalized.message || null,
        completedAt: data?.completed_at || body?.completed_at || null,
        payload: body
    };
}

async function resolveOrderFromWebhookEvent(event) {
    if (event.metadata?.order_id) {
        return loadPaymentOrderById(String(event.metadata.order_id));
    }

    if (event.providerRef) {
        const { data, error } = await adminClient
            .from("contribution_payment_orders")
            .select("*")
            .eq("provider_ref", event.providerRef)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

        if (error) {
            throw new AppError(500, "CONTRIBUTION_PAYMENT_ORDER_LOOKUP_FAILED", "Unable to resolve payment order from webhook reference.", error);
        }

        if (data) {
            return data;
        }
    }

    if (event.externalReference) {
        const { data, error } = await adminClient
            .from("contribution_payment_orders")
            .select("*")
            .eq("external_id", event.externalReference)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

        if (error) {
            throw new AppError(500, "CONTRIBUTION_PAYMENT_ORDER_LOOKUP_FAILED", "Unable to resolve payment order from webhook external reference.", error);
        }

        if (data) {
            return data;
        }
    }

    return null;
}

async function processSnippeWebhook({ headers = {}, rawBody = "" }) {
    verifyWebhookSignature(
        rawBody,
        headers["x-webhook-signature"] || headers["X-Webhook-Signature"] || "",
        headers["x-webhook-timestamp"] || headers["X-Webhook-Timestamp"] || ""
    );

    let body;
    try {
        body = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || ""));
    } catch (error) {
        throw new AppError(400, "SNIPPE_WEBHOOK_JSON_INVALID", "Snippe webhook body is not valid JSON.", error);
    }

    const event = extractWebhookEvent(body, headers);
    const webhookRecord = await storeWebhookEvent(event.eventId, event.eventType, {
        headers: {
            "x-webhook-event": headers["x-webhook-event"] || headers["X-Webhook-Event"] || null,
            "x-webhook-signature": headers["x-webhook-signature"] || headers["X-Webhook-Signature"] || null,
            "x-webhook-timestamp": headers["x-webhook-timestamp"] || headers["X-Webhook-Timestamp"] || null
        },
        body
    });

    const order = await resolveOrderFromWebhookEvent(event);
    if (!order) {
        return {
            received: true,
            processed: webhookRecord.stored,
            event_id: event.eventId,
            event_type: event.eventType,
            order_id: null,
            order_status: null
        };
    }

    if (!webhookRecord.stored) {
        return {
            received: true,
            processed: true,
            event_id: event.eventId,
            event_type: event.eventType,
            order_id: order.id,
            order_status: order.status,
            provider_ref: order.provider_ref
        };
    }

    if (event.amountValue !== null && Math.abs(toAmount(order.amount) - toAmount(event.amountValue)) > 0.009) {
        return {
            received: true,
            processed: false,
            event_id: event.eventId,
            event_type: event.eventType,
            order_id: order.id,
            order_status: order.status,
            message: "Webhook amount does not match the payment order amount."
        };
    }

    let updatedOrder = order;
    if (event.normalizedStatus === "paid") {
        updatedOrder = await markOrderCompleted(order, {
            payload: body,
            providerRef: event.providerRef,
            completedAt: event.completedAt
        });
    } else if (event.normalizedStatus === "failed" || event.normalizedStatus === "expired") {
        updatedOrder = await markOrderFailed(order, {
            status: event.normalizedStatus,
            message: event.failureReason || (event.normalizedStatus === "expired" ? "The mobile money session expired." : "The mobile money payment failed."),
            payload: body,
            providerRef: event.providerRef,
            completedAt: event.completedAt
        });
    } else {
        updatedOrder = await updatePaymentOrder(order.id, {
            latest_callback_payload: body,
            provider_ref: event.providerRef || order.provider_ref
        });
    }

    return {
        received: true,
        processed: true,
        event_id: event.eventId,
        event_type: event.eventType,
        order_id: updatedOrder.id,
        order_status: updatedOrder.status,
        provider_ref: updatedOrder.provider_ref
    };
}

module.exports = {
    initiateContributionPayment,
    getLatestContributionPaymentOrder,
    getContributionPaymentOrderStatus,
    processSnippeWebhook
};
