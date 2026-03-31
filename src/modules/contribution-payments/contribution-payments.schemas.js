const { z } = require("zod");

const latestContributionPaymentOrderQuerySchema = z.object({
    event_id: z.string().uuid()
});

const contributionPaymentOrderIdParamSchema = z.object({
    id: z.string().uuid()
});

module.exports = {
    latestContributionPaymentOrderQuerySchema,
    contributionPaymentOrderIdParamSchema
};
