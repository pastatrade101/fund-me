const { z } = require("zod");

const contributionStatusValues = ["pending", "paid", "partial", "waived"];
const contributionPaymentMethodValues = ["mobile_money", "cash", "bank_transfer", "payroll_deduction"];
const contributionEventTypeValues = ["funeral", "wedding", "medical_emergency"];
const listContributionsQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    page_size: z.coerce.number().int().positive().max(100).default(20),
    event_id: z.string().uuid().optional(),
    member_id: z.string().uuid().optional(),
    status: z.enum(contributionStatusValues).optional(),
    payment_method: z.enum(contributionPaymentMethodValues).optional(),
    event_type: z.enum(contributionEventTypeValues).optional()
});

const contributionIdParamSchema = z.object({
    id: z.string().uuid()
});

const memberPayContributionSchema = z.object({
    event_id: z.string().uuid(),
    amount: z.coerce.number().positive(),
    payment_method: z.literal("mobile_money").default("mobile_money"),
    phone: z.string().trim().min(10).max(20).optional()
});

const waiveContributionSchema = z.object({
    reason: z.string().trim().min(5).max(200)
});

module.exports = {
    listContributionsQuerySchema,
    contributionIdParamSchema,
    memberPayContributionSchema,
    waiveContributionSchema
};
