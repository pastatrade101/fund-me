const { z } = require("zod");

const loginSchema = z.object({
    email: z.string().trim().email(),
    password: z.string().min(8)
});

const forgotPasswordSchema = z.object({
    email: z.string().trim().email()
});

const resetPasswordSchema = z.object({
    token_hash: z.string().trim().min(12),
    password: z.string().min(8).max(72)
});

const completeSignupSchema = z.object({
    email: z.string().trim().email(),
    password: z.string().min(8),
    phone: z.string().min(9).max(20).optional()
});

module.exports = {
    loginSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
    completeSignupSchema
};
