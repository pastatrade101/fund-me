const { z } = require("zod");

const platformFeeSettingsBodySchema = z.object({
    platform_fee_percentage: z.coerce.number().min(0),
    gateway_fee_percentage: z.coerce.number().min(0),
    gateway_flat_fee: z.coerce.number().min(0),
    minimum_contribution_amount: z.coerce.number().positive()
});

module.exports = {
    platformFeeSettingsBodySchema
};
