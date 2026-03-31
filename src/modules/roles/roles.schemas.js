const { z } = require("zod");

const assignRoleSchema = z.object({
    user_id: z.string().uuid(),
    role_name: z.enum(["admin", "fund_manager", "member"])
});

module.exports = {
    assignRoleSchema
};
