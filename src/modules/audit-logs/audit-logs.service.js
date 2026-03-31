const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");

async function listAuditLogs(query) {
    const page = query.page || 1;
    const pageSize = query.page_size || 20;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let builder = adminClient
        .from("audit_logs")
        .select("*", { count: "exact" })
        .order("timestamp", { ascending: false })
        .range(from, to);

    if (query.entity) {
        builder = builder.eq("entity", query.entity);
    }

    if (query.action) {
        builder = builder.eq("action", query.action);
    }

    if (query.user_id) {
        builder = builder.eq("user_id", query.user_id);
    }

    if (query.search) {
        builder = builder.or(`action.ilike.%${query.search}%,entity.ilike.%${query.search}%`);
    }

    const { data, error, count } = await builder;

    if (error) {
        throw new AppError(500, "AUDIT_LOGS_FETCH_FAILED", "Unable to load audit logs.", error);
    }

    return {
        items: data || [],
        pagination: {
            page,
            page_size: pageSize,
            total: count || 0
        }
    };
}

async function getAuditLogSummary() {
    const last7Days = new Date(Date.now() - (7 * 24 * 60 * 60 * 1000)).toISOString();

    const [
        { count: totalLogs, error: totalLogsError },
        { count: last7DaysCount, error: recentCountError },
        { data: recentActors, error: recentActorsError },
        { data: latestLog, error: latestLogError }
    ] = await Promise.all([
        adminClient.from("audit_logs").select("*", { count: "exact", head: true }),
        adminClient.from("audit_logs").select("*", { count: "exact", head: true }).gte("timestamp", last7Days),
        adminClient.from("audit_logs").select("user_id").gte("timestamp", last7Days).not("user_id", "is", null),
        adminClient.from("audit_logs").select("timestamp, action, entity").order("timestamp", { ascending: false }).limit(1).maybeSingle()
    ]);

    if (totalLogsError || recentCountError || recentActorsError || latestLogError) {
        throw new AppError(500, "AUDIT_LOG_SUMMARY_FAILED", "Unable to load audit log summary.", {
            totalLogsError,
            recentCountError,
            recentActorsError,
            latestLogError
        });
    }

    return {
        total_logs: totalLogs || 0,
        last_7_days_logs: last7DaysCount || 0,
        active_actors_last_7_days: new Set((recentActors || []).map((row) => row.user_id)).size,
        latest_action_at: latestLog?.timestamp || null,
        latest_action: latestLog?.action || null,
        latest_entity: latestLog?.entity || null
    };
}

module.exports = {
    listAuditLogs,
    getAuditLogSummary
};
