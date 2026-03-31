const { adminClient } = require("../config/supabase");
const AppError = require("../utils/app-error");

async function recordAuditLog({ userId = null, action, entity, entityId = null, metadata = null }) {
    const { error } = await adminClient.from("audit_logs").insert({
        user_id: userId,
        action,
        entity,
        entity_id: entityId,
        metadata
    });

    if (error) {
        throw new AppError(500, "AUDIT_LOG_FAILED", "Unable to persist audit log.", error);
    }
}

module.exports = {
    recordAuditLog
};
