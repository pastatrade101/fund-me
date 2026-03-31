const { z } = require("zod");

const reportTypeValues = ["events", "outstanding", "members", "departments", "yearly"];

const reportFilterSchema = z.object({
    search: z.string().trim().optional(),
    event_type: z.string().trim().optional(),
    department: z.string().trim().optional(),
    member_id: z.string().uuid().optional(),
    status: z.enum(["pending", "paid", "partial", "waived"]).optional(),
    date_from: z.string().date().optional(),
    date_to: z.string().date().optional()
});

const reportExportQuerySchema = reportFilterSchema.extend({
    report: z.enum(reportTypeValues)
});

module.exports = {
    reportFilterSchema,
    reportExportQuerySchema,
    reportTypeValues
};
