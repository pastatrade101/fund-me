const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { recordAuditLog } = require("../../services/audit.service");

async function listRoles() {
    const { data, error } = await adminClient
        .from("roles")
        .select("*")
        .order("name");

    if (error) {
        throw new AppError(500, "ROLES_FETCH_FAILED", "Unable to load roles.", error);
    }

    return data || [];
}

async function assignRole(payload, actor) {
    const { data: role, error: roleError } = await adminClient
        .from("roles")
        .select("*")
        .eq("name", payload.role_name)
        .single();

    if (roleError || !role) {
        throw new AppError(404, "ROLE_NOT_FOUND", "Requested role was not found.");
    }

    const { error } = await adminClient
        .from("user_roles")
        .upsert({
            user_id: payload.user_id,
            role_id: role.id
        }, { onConflict: "user_id,role_id" });

    if (error) {
        throw new AppError(500, "ROLE_ASSIGN_FAILED", "Unable to assign role.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "ROLE_ASSIGNED",
        entity: "user_roles",
        metadata: payload
    });

    return {
        user_id: payload.user_id,
        role_name: payload.role_name
    };
}

module.exports = {
    listRoles,
    assignRole
};
