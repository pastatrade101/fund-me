const { createClient } = require("@supabase/supabase-js");

const env = require("../../config/env");
const { adminClient, anonClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { recordAuditLog } = require("../../services/audit.service");

function createRecoveryClient() {
    return createClient(env.supabaseUrl, env.supabaseAnonKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false
        }
    });
}

async function login(credentials) {
    const { data, error } = await anonClient.auth.signInWithPassword(credentials);

    if (error || !data?.session) {
        throw new AppError(401, "LOGIN_FAILED", error?.message || "Unable to sign in with the provided credentials.");
    }

    return data;
}

async function forgotPassword(payload) {
    const normalizedEmail = payload.email.trim().toLowerCase();
    const { data: member, error: memberError } = await adminClient
        .from("members")
        .select("id, email, auth_user_id")
        .ilike("email", normalizedEmail)
        .limit(1)
        .maybeSingle();

    if (memberError) {
        throw new AppError(500, "MEMBER_LOOKUP_FAILED", "Unable to prepare member password recovery.", memberError);
    }

    if (member?.auth_user_id) {
        const redirectTo = new URL("/reset-password", env.appUrl).toString();
        const { error } = await anonClient.auth.resetPasswordForEmail(normalizedEmail, { redirectTo });

        if (error) {
            throw new AppError(500, "PASSWORD_RESET_REQUEST_FAILED", "Unable to send the recovery email.", error);
        }
    }

    return {
        delivered: true,
        message: "If a matching member account exists, a reset email has been sent."
    };
}

async function resetPassword(payload) {
    const recoveryClient = createRecoveryClient();
    const { data: verificationData, error: verificationError } = await recoveryClient.auth.verifyOtp({
        token_hash: payload.token_hash,
        type: "recovery"
    });

    if (verificationError || !verificationData?.user) {
        throw new AppError(400, "PASSWORD_RESET_LINK_INVALID", "This password reset link is invalid or has expired.", verificationError);
    }

    if (verificationData.session?.access_token && verificationData.session?.refresh_token) {
        const { error: setSessionError } = await recoveryClient.auth.setSession({
            access_token: verificationData.session.access_token,
            refresh_token: verificationData.session.refresh_token
        });

        if (setSessionError) {
            throw new AppError(400, "PASSWORD_RESET_LINK_INVALID", "This password reset link is invalid or has expired.", setSessionError);
        }
    }

    const { data: updateData, error: updateError } = await recoveryClient.auth.updateUser({
        password: payload.password
    });

    if (updateError || !updateData?.user) {
        throw new AppError(500, "PASSWORD_RESET_FAILED", "Unable to set the new password.", updateError);
    }

    const { data: member, error: memberError } = await adminClient
        .from("members")
        .select("id")
        .eq("auth_user_id", updateData.user.id)
        .limit(1)
        .maybeSingle();

    if (memberError) {
        throw new AppError(500, "MEMBER_LOOKUP_FAILED", "Unable to finish member password reset.", memberError);
    }

    await recordAuditLog({
        userId: updateData.user.id,
        action: "MEMBER_PASSWORD_RESET_COMPLETED",
        entity: "members",
        entityId: member?.id || null,
        metadata: { source: "password_recovery" }
    });

    return {
        reset: true
    };
}

async function completeMemberSignup(payload) {
    const { data: member, error: memberError } = await adminClient
        .from("members")
        .select("*")
        .eq("email", payload.email)
        .limit(1)
        .maybeSingle();

    if (memberError) {
        throw new AppError(500, "MEMBER_LOOKUP_FAILED", "Unable to find member invite.", memberError);
    }

    if (!member) {
        throw new AppError(404, "MEMBER_INVITE_NOT_FOUND", "No member invite exists for this email.");
    }

    if (member.auth_user_id) {
        throw new AppError(409, "MEMBER_ALREADY_ACTIVATED", "This member has already completed signup.");
    }

    const { data: authResult, error: authError } = await adminClient.auth.admin.createUser({
        email: payload.email,
        password: payload.password,
        email_confirm: true,
        phone: payload.phone || member.phone || undefined,
        user_metadata: {
            full_name: member.full_name,
            member_id: member.id
        }
    });

    if (authError || !authResult?.user) {
        throw new AppError(500, "AUTH_USER_CREATE_FAILED", authError?.message || "Unable to create auth user.");
    }

    const { error: memberUpdateError } = await adminClient
        .from("members")
        .update({
            auth_user_id: authResult.user.id,
            phone: payload.phone || member.phone,
            status: "active",
            updated_at: new Date().toISOString()
        })
        .eq("id", member.id);

    if (memberUpdateError) {
        throw new AppError(500, "MEMBER_ACTIVATION_FAILED", "Unable to attach auth user to member record.", memberUpdateError);
    }

    const { data: memberRole, error: memberRoleError } = await adminClient
        .from("roles")
        .select("id")
        .eq("name", "member")
        .limit(1)
        .single();

    if (memberRoleError || !memberRole) {
        throw new AppError(500, "ROLE_NOT_FOUND", "Role member is missing from the database.", memberRoleError);
    }

    const { error: roleAssignmentError } = await adminClient
        .from("user_roles")
        .upsert({
            user_id: authResult.user.id,
            role_id: memberRole.id
        }, { onConflict: "user_id,role_id" });

    if (roleAssignmentError) {
        throw new AppError(500, "ROLE_ASSIGNMENT_FAILED", "Unable to assign member role.", roleAssignmentError);
    }

    await recordAuditLog({
        userId: authResult.user.id,
        action: "MEMBER_SIGNUP_COMPLETED",
        entity: "members",
        entityId: member.id,
        metadata: { email: payload.email }
    });

    return {
        user_id: authResult.user.id,
        member_id: member.id,
        status: "active"
    };
}

async function getCurrentUserProfile(user) {
    const [{ data: member, error: memberError }, { data: staff, error: staffError }] = await Promise.all([
        adminClient
            .from("members")
            .select("*")
            .eq("auth_user_id", user.id)
            .limit(1)
            .maybeSingle(),
        adminClient
            .from("staff_profiles")
            .select("*")
            .eq("auth_user_id", user.id)
            .limit(1)
            .maybeSingle()
    ]);

    if (memberError) {
        throw new AppError(500, "MEMBER_PROFILE_FAILED", "Unable to load member profile.", memberError);
    }

    if (staffError) {
        throw new AppError(500, "STAFF_PROFILE_FAILED", "Unable to load staff profile.", staffError);
    }

    return {
        id: user.id,
        email: user.email,
        roles: user.roles,
        member,
        staff
    };
}

module.exports = {
    login,
    forgotPassword,
    resetPassword,
    completeMemberSignup,
    getCurrentUserProfile
};
