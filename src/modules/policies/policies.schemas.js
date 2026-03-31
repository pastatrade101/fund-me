const { z } = require("zod");
const { employmentTypeValues, familyRelationValues, policyEventTypes } = require("./policy.constants");

const listPoliciesQuerySchema = z.object({
    search: z.string().trim().optional(),
    event_type: z.string().trim().optional(),
    is_active: z.enum(["true", "false"]).optional()
});

const policyMutationSchema = z.object({
    name: z.string().trim().min(3).max(120),
    event_type: z.enum(policyEventTypes),
    amount: z.coerce.number().positive(),
    eligible_employment_types: z.array(z.enum(employmentTypeValues)).min(1),
    eligible_family: z.array(z.enum(familyRelationValues)).min(1),
    deadline_days: z.coerce.number().int().positive().max(60),
    is_active: z.boolean().optional().default(true)
});

const createPolicySchema = policyMutationSchema;

const updatePolicySchema = policyMutationSchema.partial().refine((value) => Object.keys(value).length > 0, {
    message: "At least one field is required."
});

const policyIdParamSchema = z.object({
    id: z.string().uuid()
});

module.exports = {
    listPoliciesQuerySchema,
    createPolicySchema,
    updatePolicySchema,
    policyIdParamSchema
};
