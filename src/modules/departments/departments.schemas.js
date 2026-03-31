const { z } = require("zod");

const departmentStatusValues = ["active", "inactive"];

const listDepartmentsQuerySchema = z.object({
    status: z.enum(departmentStatusValues).optional(),
    search: z.string().trim().optional()
});

const createDepartmentSchema = z.object({
    name: z.string().trim().min(2).max(100),
    status: z.enum(departmentStatusValues).default("active")
});

const updateDepartmentStatusSchema = z.object({
    status: z.enum(departmentStatusValues)
});

const departmentIdParamSchema = z.object({
    id: z.string().uuid()
});

module.exports = {
    departmentStatusValues,
    listDepartmentsQuerySchema,
    createDepartmentSchema,
    updateDepartmentStatusSchema,
    departmentIdParamSchema
};
