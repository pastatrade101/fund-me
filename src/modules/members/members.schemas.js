const { z } = require("zod");

const memberStatusValues = ["pending_signup", "active", "inactive"];
const employmentTypeValues = ["permanent", "contract", "intern"];

const listMembersQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    page_size: z.coerce.number().int().positive().max(100).default(20),
    search: z.string().trim().optional(),
    department: z.string().trim().optional(),
    status: z.enum(memberStatusValues).optional()
});

const createMemberSchema = z.object({
    full_name: z.string().trim().min(3).max(120),
    department: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(9).max(20),
    email: z.string().trim().email(),
    employment_type: z.enum(employmentTypeValues),
    status: z.enum(memberStatusValues).default("active"),
    temporary_password: z.string().min(8).max(72)
});

const updateMemberSchema = z.object({
    full_name: z.string().trim().min(3).max(120),
    department: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(9).max(20),
    email: z.string().trim().email(),
    employment_type: z.enum(employmentTypeValues),
    status: z.enum(memberStatusValues),
    temporary_password: z.string().min(8).max(72).optional()
});

const updateMemberStatusSchema = z.object({
    status: z.enum(memberStatusValues)
});

const updateOwnMemberProfileSchema = z.object({
    full_name: z.string().trim().min(3).max(120),
    phone: z.string().trim().min(9).max(20)
});

const memberIdParamSchema = z.object({
    id: z.string().uuid()
});

module.exports = {
    listMembersQuerySchema,
    createMemberSchema,
    updateMemberSchema,
    updateMemberStatusSchema,
    updateOwnMemberProfileSchema,
    memberIdParamSchema
};
