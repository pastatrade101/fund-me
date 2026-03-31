const asyncHandler = require("../../utils/async-handler");
const contributionPaymentService = require("./contribution-payments.service");

const getLatestContributionPaymentOrder = asyncHandler(async (req, res) => {
    const result = await contributionPaymentService.getLatestContributionPaymentOrder(req.validated.query.event_id, req.user);
    res.json({ data: result });
});

const getContributionPaymentOrderStatus = asyncHandler(async (req, res) => {
    const result = await contributionPaymentService.getContributionPaymentOrderStatus(req.validated.params.id, req.user);
    res.json({ data: result });
});

async function handleSnippeWebhook(req, res) {
    try {
        const result = await contributionPaymentService.processSnippeWebhook({
            headers: req.headers,
            rawBody: req.body,
            ip: req.ip,
            userAgent: req.get("user-agent") || null
        });

        res.status(200).json({ data: result });
    } catch (error) {
        if (error?.code === "SNIPPE_SIGNATURE_INVALID" || error?.code === "SNIPPE_SIGNATURE_MISSING" || error?.code === "SNIPPE_TIMESTAMP_MISSING") {
            return res.status(401).json({
                error: {
                    code: error.code,
                    message: error.message
                }
            });
        }

        if (error?.code === "SNIPPE_WEBHOOK_JSON_INVALID") {
            return res.status(400).json({
                error: {
                    code: error.code,
                    message: error.message
                }
            });
        }

        console.error("[snippe-webhook] contribution payment processing failed", {
            code: error?.code,
            message: error?.message,
            details: error?.details
        });

        return res.status(200).json({
            data: {
                received: true,
                processed: false,
                code: error?.code || "CONTRIBUTION_PAYMENT_WEBHOOK_FAILED",
                message: error?.message || "Webhook received but could not be processed."
            }
        });
    }
}

module.exports = {
    getLatestContributionPaymentOrder,
    getContributionPaymentOrderStatus,
    handleSnippeWebhook
};
