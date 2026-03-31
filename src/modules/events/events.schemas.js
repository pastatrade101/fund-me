const { z } = require("zod");

const eventStatusValues = ["draft", "active", "collection", "closed", "archived"];
const relationshipValues = ["member", "spouse", "parent", "child"];

const listEventsQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    page_size: z.coerce.number().int().positive().max(100).default(20),
    status: z.enum(eventStatusValues).optional(),
    event_type: z.string().trim().optional()
});

const eventWizardSchema = z.object({
    title: z.string().trim().min(3).max(150),
    description: z.string().trim().max(500).optional().or(z.literal("")),
    beneficiary_name: z.string().trim().min(2).max(120),
    relationship_to_member: z.enum(relationshipValues),
    policy_id: z.string().uuid(),
    target_amount: z.coerce.number().positive(),
    deadline: z.string().datetime()
});

const previewEventSchema = eventWizardSchema;
const createEventSchema = eventWizardSchema;
const updateEventSchema = z.object({
    title: z.string().trim().min(3).max(150).optional(),
    description: z.string().trim().max(500).optional().or(z.literal("")),
    beneficiary_name: z.string().trim().min(2).max(120).optional(),
    relationship_to_member: z.enum(relationshipValues).optional(),
    target_amount: z.coerce.number().positive().optional(),
    deadline: z.string().datetime().optional()
}).refine((value) => Object.keys(value).length > 0, {
    message: "At least one field is required."
});

const eventIdParamSchema = z.object({
    id: z.string().uuid()
});

module.exports = {
    listEventsQuerySchema,
    previewEventSchema,
    createEventSchema,
    updateEventSchema,
    eventIdParamSchema,
    eventStatusValues
};
