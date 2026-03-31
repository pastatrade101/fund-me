const { z } = require("zod");

const notificationActivityQuerySchema = z.object({
    limit: z.coerce.number().int().positive().max(100).default(20)
});

module.exports = {
    notificationActivityQuerySchema
};
