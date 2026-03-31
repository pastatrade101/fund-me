const { z } = require("zod");

const listAuditLogsQuerySchema = z.object({
    page: z.coerce.number().int().positive().default(1),
    page_size: z.coerce.number().int().positive().max(100).default(20),
    search: z.string().trim().optional(),
    entity: z.string().trim().optional(),
    action: z.string().trim().optional(),
    user_id: z.string().uuid().optional()
});

module.exports = {
    listAuditLogsQuerySchema
};
