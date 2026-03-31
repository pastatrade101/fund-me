const { z } = require("zod");

const staffStatusValues = ["active", "inactive"];

const listStaffQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    page_size: z.coerce.number().int().positive().max(100).default(20),
    search: z.string().trim().optional(),
    status: z.enum(staffStatusValues).optional()
});

const createStaffSchema = z.object({
    full_name: z.string().trim().min(3).max(120),
    phone: z.string().trim().min(9).max(20),
    email: z.string().trim().email(),
    role: z.literal("fund_manager").default("fund_manager"),
    status: z.enum(staffStatusValues).default("active"),
    temporary_password: z.string().min(8).max(72)
});

const updateStaffStatusSchema = z.object({
    status: z.enum(staffStatusValues)
});

const staffIdParamSchema = z.object({
    id: z.string().uuid()
});

module.exports = {
    listStaffQuerySchema,
    createStaffSchema,
    updateStaffStatusSchema,
    staffIdParamSchema
};
