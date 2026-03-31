const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");

async function getRecentActivity(query) {
    const { data, error } = await adminClient
        .from("audit_logs")
        .select("*")
        .order("timestamp", { ascending: false })
        .limit(query.limit || 20);

    if (error) {
        throw new AppError(500, "NOTIFICATION_ACTIVITY_FAILED", "Unable to load recent system activity.", error);
    }

    return data || [];
}

module.exports = {
    getRecentActivity
};
