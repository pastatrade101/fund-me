const AppError = require("../utils/app-error");
const { adminClient, getAuthUser } = require("../config/supabase");

async function loadUserRoles(userId) {
    const { data, error } = await adminClient
        .from("user_roles")
        .select("role_id, roles(name)")
        .eq("user_id", userId);

    if (error) {
        throw new AppError(500, "ROLE_LOOKUP_FAILED", "Unable to load user roles.");
    }

    return (data || [])
        .map((row) => row.roles?.name)
        .filter(Boolean);
}

async function loadMemberProfile(userId, email) {
    let query = adminClient
        .from("members")
        .select("id, full_name, department, employment_type, status, phone, email")
        .eq("auth_user_id", userId)
        .limit(1);

    let { data, error } = await query.maybeSingle();

    if (!data && !error && email) {
        ({ data, error } = await adminClient
            .from("members")
            .select("id, full_name, department, employment_type, status, phone, email")
            .eq("email", email)
            .limit(1)
            .maybeSingle());
    }

    if (error) {
        throw new AppError(500, "MEMBER_LOOKUP_FAILED", "Unable to resolve member profile.");
    }

    return data || null;
}

async function loadStaffProfile(userId, email) {
    let query = adminClient
        .from("staff_profiles")
        .select("id, full_name, phone, email, role, status, created_at")
        .eq("auth_user_id", userId)
        .limit(1);

    let { data, error } = await query.maybeSingle();

    if (!data && !error && email) {
        ({ data, error } = await adminClient
            .from("staff_profiles")
            .select("id, full_name, phone, email, role, status, created_at")
            .eq("email", email)
            .limit(1)
            .maybeSingle());
    }

    if (error) {
        throw new AppError(500, "STAFF_LOOKUP_FAILED", "Unable to resolve staff profile.");
    }

    return data || null;
}

module.exports = async (req, res, next) => {
    try {
        const authorization = req.header("authorization") || "";
        const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";

        if (!token) {
            throw new AppError(401, "AUTH_TOKEN_REQUIRED", "A bearer token is required.");
        }

        const user = await getAuthUser(token);

        if (!user) {
            throw new AppError(401, "AUTH_TOKEN_INVALID", "The provided bearer token is invalid.");
        }

        const roles = await loadUserRoles(user.id);
        const member = await loadMemberProfile(user.id, user.email || "");
        const staff = await loadStaffProfile(user.id, user.email || "");

        if (member && !roles.includes("member")) {
            roles.push("member");
        }

        req.user = {
            id: user.id,
            email: user.email,
            roles,
            member,
            staff
        };

        next();
    } catch (error) {
        next(error);
    }
};
