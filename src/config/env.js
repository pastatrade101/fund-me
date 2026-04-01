const { z } = require("zod");

const envSchema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().default("0.0.0.0"),
    PORT: z.coerce.number().int().positive().default(5001),
    API_PREFIX: z.string().default("/api"),
    BODY_LIMIT: z.string().default("1mb"),
    CORS_ORIGINS: z.string().default("http://localhost:5174,http://127.0.0.1:5174"),
    APP_URL: z.string().url().default("http://localhost:5174"),
    SUPABASE_URL: z.string().url(),
    SUPABASE_ANON_KEY: z.string().min(20),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
    REPORT_EXPORT_BRAND: z.string().default("Fund-Me"),
    SNIPPE_ENABLED: z.coerce.boolean().default(false),
    SNIPPE_API_KEY: z.string().optional(),
    SNIPPE_BASE_URL: z.string().url().default("https://api.snippe.sh"),
    SNIPPE_CURRENCY: z.string().default("TZS"),
    SNIPPE_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
    SNIPPE_INTENT_TTL_SECONDS: z.coerce.number().int().positive().default(600),
    SNIPPE_WEBHOOK_SECRET: z.string().optional(),
    SNIPPE_WEBHOOK_URL: z.string().url().optional(),
    SNIPPE_SOURCE_LABEL: z.string().default("fund_me"),
    PUPPETEER_EXECUTABLE_PATH: z.string().optional()
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid Fund-Me environment configuration: ${issues}`);
}

const env = parsed.data;

module.exports = {
    nodeEnv: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    apiPrefix: env.API_PREFIX,
    bodyLimit: env.BODY_LIMIT,
    corsOrigins: env.CORS_ORIGINS.split(",").map((value) => value.trim()).filter(Boolean),
    appUrl: env.APP_URL,
    supabaseUrl: env.SUPABASE_URL,
    supabaseAnonKey: env.SUPABASE_ANON_KEY,
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    reportExportBrand: env.REPORT_EXPORT_BRAND,
    snippeEnabled: env.SNIPPE_ENABLED,
    snippeApiKey: env.SNIPPE_API_KEY || "",
    snippeBaseUrl: env.SNIPPE_BASE_URL,
    snippeCurrency: env.SNIPPE_CURRENCY,
    snippeTimeoutMs: env.SNIPPE_TIMEOUT_MS,
    snippeIntentTtlSeconds: env.SNIPPE_INTENT_TTL_SECONDS,
    snippeWebhookSecret: env.SNIPPE_WEBHOOK_SECRET || "",
    snippeWebhookUrl: env.SNIPPE_WEBHOOK_URL || "",
    snippeSourceLabel: env.SNIPPE_SOURCE_LABEL,
    puppeteerExecutablePath: env.PUPPETEER_EXECUTABLE_PATH || ""
};
