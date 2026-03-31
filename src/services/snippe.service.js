const crypto = require("crypto");

const env = require("../config/env");
const AppError = require("../utils/app-error");

function normalizePhoneForSnippe(phone) {
    const digits = String(phone || "").replace(/[^\d]/g, "");

    if (!digits) {
        return "";
    }

    if (digits.startsWith("255")) {
        return digits;
    }

    if (digits.startsWith("0")) {
        return `255${digits.slice(1)}`;
    }

    return digits;
}

function redactForLog(value) {
    if (Array.isArray(value)) {
        return value.map((entry) => redactForLog(entry));
    }

    if (!value || typeof value !== "object") {
        return value;
    }

    const next = {};
    for (const [key, entry] of Object.entries(value)) {
        if (["phone_number", "phone", "phoneNumber", "email", "Authorization", "authorization", "api_key"].includes(key)) {
            next[key] = typeof entry === "string" && entry.length > 4
                ? `${"*".repeat(Math.max(entry.length - 4, 0))}${entry.slice(-4)}`
                : "****";
        } else {
            next[key] = redactForLog(entry);
        }
    }

    return next;
}

async function parseJsonResponse(response) {
    const text = await response.text();

    if (!text) {
        return {};
    }

    try {
        return JSON.parse(text);
    } catch {
        return { raw: text };
    }
}

async function requestJson(url, { method = "GET", headers = {}, body, timeoutMs = 15000 } = {}) {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: controller.signal
        });

        const payload = await parseJsonResponse(response);
        return { response, payload };
    } catch (error) {
        if (String(error?.name || "").toLowerCase() === "aborterror") {
            throw new AppError(504, "SNIPPE_TIMEOUT", "Snippe request timed out.");
        }

        throw error;
    } finally {
        clearTimeout(timeoutHandle);
    }
}

function assertSnippeConfigured() {
    if (!env.snippeEnabled) {
        throw new AppError(503, "SNIPPE_DISABLED", "Snippe is not enabled in this environment.");
    }

    if (!env.snippeApiKey) {
        throw new AppError(500, "SNIPPE_CONFIG_MISSING", "Snippe API key is not configured.");
    }
}

function resolveWebhookUrl() {
    if (!env.snippeWebhookUrl) {
        throw new AppError(500, "SNIPPE_WEBHOOK_URL_MISSING", "Snippe webhook URL is not configured.");
    }

    return env.snippeWebhookUrl;
}

async function createPaymentIntent({
    amount,
    currency,
    externalId,
    accountNumber,
    customer = {},
    metadata = {},
    idempotencyKey
}) {
    assertSnippeConfigured();

    const url = `${env.snippeBaseUrl.replace(/\/$/, "")}/v1/payments`;
    const fullName = String(customer.name || "").trim() || "Fund-Me Member";
    const nameParts = fullName.split(/\s+/).filter(Boolean);
    const firstname = nameParts[0] || "Fund-Me";
    const lastname = nameParts.slice(1).join(" ") || "Member";
    const payload = {
        payment_type: "mobile",
        details: {
            amount: Math.round(Number(amount)),
            currency: String(currency || env.snippeCurrency)
        },
        phone_number: normalizePhoneForSnippe(accountNumber),
        webhook_url: resolveWebhookUrl(),
        customer: {
            firstname,
            lastname,
            email: String(customer.email || "").trim() || "member@fund-me.local"
        },
        metadata: {
            ...metadata,
            external_id: String(externalId),
            source: metadata.source || env.snippeSourceLabel
        }
    };

    console.log("[snippe] payment request", {
        url,
        payload: redactForLog(payload)
    });

    const { response, payload: responsePayload } = await requestJson(url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${env.snippeApiKey}`,
            "Content-Type": "application/json",
            ...(idempotencyKey ? { "Idempotency-Key": String(idempotencyKey) } : {})
        },
        body: payload,
        timeoutMs: env.snippeTimeoutMs
    });

    console.log("[snippe] payment response", {
        status: response.status,
        payload: redactForLog(responsePayload)
    });

    if (!response.ok) {
        throw new AppError(
            502,
            "SNIPPE_PAYMENT_FAILED",
            responsePayload?.message || responsePayload?.error || "Unable to initiate Snippe payment.",
            responsePayload
        );
    }

    const paymentData = responsePayload?.data || responsePayload?.payment || responsePayload;
    return {
        requestPayload: payload,
        responsePayload,
        providerRef: paymentData?.reference || paymentData?.id || paymentData?.payment_id || null,
        expiresAt: paymentData?.expires_at || paymentData?.expiresAt || null,
        status: String(paymentData?.status || "").trim().toLowerCase() || null
    };
}

async function getPaymentStatus(reference) {
    assertSnippeConfigured();

    const providerRef = String(reference || "").trim();
    if (!providerRef) {
        throw new AppError(400, "SNIPPE_REFERENCE_REQUIRED", "Snippe payment reference is required.");
    }

    const url = `${env.snippeBaseUrl.replace(/\/$/, "")}/v1/payments/${encodeURIComponent(providerRef)}`;
    const { response, payload } = await requestJson(url, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${env.snippeApiKey}`
        },
        timeoutMs: env.snippeTimeoutMs
    });

    console.log("[snippe] payment status response", {
        url,
        reference: providerRef,
        status: response.status,
        payload: redactForLog(payload)
    });

    if (response.status === 404) {
        return {
            found: false,
            providerRef,
            responsePayload: payload
        };
    }

    if (!response.ok) {
        throw new AppError(
            502,
            "SNIPPE_STATUS_CHECK_FAILED",
            payload?.message || payload?.error || "Unable to query Snippe payment status.",
            payload
        );
    }

    const paymentData = payload?.data || payload?.payment || payload;
    return {
        found: true,
        providerRef: paymentData?.reference || paymentData?.id || providerRef,
        externalReference: paymentData?.external_reference || paymentData?.externalReference || null,
        status: String(paymentData?.status || payload?.status || "").trim().toLowerCase(),
        amountValue: Number(paymentData?.amount?.value ?? paymentData?.amount ?? NaN),
        amountCurrency: paymentData?.amount?.currency ? String(paymentData.amount.currency).trim().toUpperCase() : null,
        completedAt: paymentData?.completed_at || paymentData?.completedAt || null,
        expiresAt: paymentData?.expires_at || paymentData?.expiresAt || null,
        metadata: paymentData?.metadata && typeof paymentData.metadata === "object" ? paymentData.metadata : {},
        responsePayload: payload,
        payment: paymentData
    };
}

function verifyWebhookSignature(rawBody, signature, timestamp = "") {
    if (!env.snippeWebhookSecret) {
        throw new AppError(500, "SNIPPE_WEBHOOK_SECRET_MISSING", "Snippe webhook secret is not configured.");
    }

    const provided = String(signature || "").trim().replace(/^sha256=/i, "");
    const timestampValue = String(timestamp || "").trim();

    if (!provided) {
        throw new AppError(401, "SNIPPE_SIGNATURE_MISSING", "Snippe webhook signature is missing.");
    }

    if (!timestampValue) {
        throw new AppError(401, "SNIPPE_TIMESTAMP_MISSING", "Snippe webhook timestamp is missing.");
    }

    const payloadBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
    const payload = payloadBuffer.toString("utf8");
    const computed = crypto
        .createHmac("sha256", env.snippeWebhookSecret)
        .update(`${timestampValue}.${payload}`, "utf8")
        .digest("hex");

    const providedBuffer = Buffer.from(provided, "hex");
    const computedBuffer = Buffer.from(computed, "hex");

    if (providedBuffer.length !== computedBuffer.length || !crypto.timingSafeEqual(providedBuffer, computedBuffer)) {
        throw new AppError(401, "SNIPPE_SIGNATURE_INVALID", "Snippe webhook signature is invalid.");
    }
}

function normalizeWebhookStatus(body = {}, headers = {}) {
    const data = body?.data && typeof body.data === "object" ? body.data : {};
    const metadata = data?.metadata && typeof data.metadata === "object" ? data.metadata : {};
    const eventType = String(body?.type || body?.event || headers["x-webhook-event"] || headers["X-Webhook-Event"] || "").trim().toLowerCase();
    const rawStatus = String(data?.status || body?.status || "").trim().toLowerCase();
    const failureReason = String(data?.failure_reason || body?.failure_reason || body?.message || "").trim();

    let status = "pending";
    if (eventType === "payment.completed" || ["completed", "paid", "successful", "success"].includes(rawStatus)) {
        status = "paid";
    } else if (
        ["payment.failed", "payment.cancelled", "payment.canceled", "payment.expired", "payment.voided"].includes(eventType)
        || ["failed", "declined", "rejected", "cancelled", "canceled", "expired", "voided"].includes(rawStatus)
    ) {
        status = String(failureReason || "").toLowerCase().includes("expire") || rawStatus === "expired" || eventType === "payment.expired"
            ? "expired"
            : "failed";
    }

    return {
        eventType,
        status,
        statusRaw: rawStatus || eventType || null,
        providerRef: data?.reference ? String(data.reference) : null,
        externalReference: data?.external_reference ? String(data.external_reference) : null,
        message: failureReason || null,
        metadata
    };
}

module.exports = {
    normalizePhoneForSnippe,
    createPaymentIntent,
    getPaymentStatus,
    verifyWebhookSignature,
    normalizeWebhookStatus
};
