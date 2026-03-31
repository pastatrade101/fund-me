const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { recordAuditLog } = require("../../services/audit.service");
const { normalizeTanzaniaPhoneToE164 } = require("../../utils/phone");

async function resolveRoleId(roleName) {
    const { data, error } = await adminClient
        .from("roles")
        .select("id")
        .eq("name", roleName)
        .limit(1)
        .single();

    if (error || !data) {
        throw new AppError(500, "ROLE_NOT_FOUND", `Role ${roleName} is missing from the database.`);
    }

    return data.id;
}

async function listStaff(query) {
    const page = query.page || 1;
    const pageSize = query.page_size || 20;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let builder = adminClient
        .from("staff_profiles")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(from, to);

    if (query.status) {
        builder = builder.eq("status", query.status);
    }

    if (query.search) {
        builder = builder.or(`full_name.ilike.%${query.search}%,email.ilike.%${query.search}%,phone.ilike.%${query.search}%`);
    }

    const { data, error, count } = await builder;

    if (error) {
        throw new AppError(500, "STAFF_FETCH_FAILED", "Unable to load staff accounts.", error);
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

async function getStaffSummary() {
    const [{ data: staff, error: staffError }, { count: memberCount, error: memberCountError }] = await Promise.all([
        adminClient.from("staff_profiles").select("id, status, role"),
        adminClient.from("members").select("*", { count: "exact", head: true })
    ]);

    if (staffError) {
        throw new AppError(500, "STAFF_SUMMARY_FAILED", "Unable to load staff summary.", staffError);
    }

    if (memberCountError) {
        throw new AppError(500, "MEMBER_COUNT_FAILED", "Unable to load member count.", memberCountError);
    }

    const staffRows = staff || [];

    return {
        total_staff: staffRows.length,
        fund_managers: staffRows.filter((row) => row.role === "fund_manager").length,
        active_fund_managers: staffRows.filter((row) => row.role === "fund_manager" && row.status === "active").length,
        inactive_staff: staffRows.filter((row) => row.status === "inactive").length,
        total_members: memberCount || 0
    };
}

async function createStaff(payload, actor) {
    const normalizedPhone = normalizeTanzaniaPhoneToE164(payload.phone, "STAFF_PHONE_INVALID");
    const normalizedEmail = payload.email.trim().toLowerCase();

    const { data: existing, error: existingError } = await adminClient
        .from("staff_profiles")
        .select("id")
        .or(`email.eq.${normalizedEmail},phone.eq.${normalizedPhone}`)
        .limit(1);

    if (existingError) {
        throw new AppError(500, "STAFF_DUPLICATE_CHECK_FAILED", "Unable to validate staff uniqueness.", existingError);
    }

    if ((existing || []).length) {
        throw new AppError(409, "STAFF_ALREADY_EXISTS", "A staff account with this email or phone already exists.");
    }

    const { data: authResult, error: authError } = await adminClient.auth.admin.createUser({
        email: normalizedEmail,
        password: payload.temporary_password,
        email_confirm: true,
        phone: normalizedPhone,
        user_metadata: {
            full_name: payload.full_name,
            role: payload.role
        }
    });

    if (authError || !authResult?.user) {
        throw new AppError(500, "STAFF_AUTH_CREATE_FAILED", authError?.message || "Unable to create staff auth account.");
    }

    try {
        const { data: staffProfile, error: profileError } = await adminClient
            .from("staff_profiles")
            .insert({
                auth_user_id: authResult.user.id,
                full_name: payload.full_name,
                phone: normalizedPhone,
                email: normalizedEmail,
                role: payload.role,
                status: payload.status
            })
            .select("*")
            .single();

        if (profileError || !staffProfile) {
            throw new AppError(500, "STAFF_PROFILE_CREATE_FAILED", "Unable to create staff profile.", profileError);
        }

        const roleId = await resolveRoleId(payload.role);
        const { error: roleError } = await adminClient
            .from("user_roles")
            .upsert({
                user_id: authResult.user.id,
                role_id: roleId
            }, { onConflict: "user_id,role_id" });

        if (roleError) {
            throw new AppError(500, "STAFF_ROLE_ASSIGN_FAILED", "Unable to assign staff role.", roleError);
        }

        await recordAuditLog({
            userId: actor.id,
            action: "STAFF_ACCOUNT_CREATED",
            entity: "staff_profiles",
            entityId: staffProfile.id,
            metadata: {
                role: staffProfile.role,
                status: staffProfile.status,
                email: staffProfile.email
            }
        });

        return staffProfile;
    } catch (error) {
        await adminClient.auth.admin.deleteUser(authResult.user.id);
        throw error;
    }
}

async function updateStaffStatus(staffId, payload, actor) {
    const { data, error } = await adminClient
        .from("staff_profiles")
        .update({
            status: payload.status,
            updated_at: new Date().toISOString()
        })
        .eq("id", staffId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "STAFF_STATUS_UPDATE_FAILED", "Unable to update staff status.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "STAFF_STATUS_UPDATED",
        entity: "staff_profiles",
        entityId: staffId,
        metadata: { status: payload.status }
    });

    return data;
}

module.exports = {
    listStaff,
    getStaffSummary,
    createStaff,
    updateStaffStatus
};
