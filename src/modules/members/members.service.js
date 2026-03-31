const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { recordAuditLog } = require("../../services/audit.service");
const { assertDepartmentsExist } = require("../departments/departments.service");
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

async function getMemberOrThrow(memberId) {
    const { data, error } = await adminClient
        .from("members")
        .select("*")
        .eq("id", memberId)
        .limit(1)
        .maybeSingle();

    if (error) {
        throw new AppError(500, "MEMBER_LOOKUP_FAILED", "Unable to load member.", error);
    }

    if (!data) {
        throw new AppError(404, "MEMBER_NOT_FOUND", "Member record was not found.");
    }

    return data;
}

async function assertMemberUnique({ email, phone, excludeId }) {
    const { data, error } = await adminClient
        .from("members")
        .select("id")
        .or(`email.eq.${email},phone.eq.${phone}`);

    if (error) {
        throw new AppError(500, "MEMBER_DUPLICATE_CHECK_FAILED", "Unable to validate member uniqueness.", error);
    }

    const conflictingRow = (data || []).find((row) => row.id !== excludeId);

    if (conflictingRow) {
        throw new AppError(409, "MEMBER_ALREADY_EXISTS", "A member with this email or phone already exists.");
    }
}

function resolveMemberStatus(requestedStatus, hasAuthAccount) {
    if (requestedStatus === "inactive") {
        return "inactive";
    }

    return hasAuthAccount ? "active" : "pending_signup";
}

async function listMembers(query) {
    const page = query.page || 1;
    const pageSize = query.page_size || 20;
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let builder = adminClient
        .from("members")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(from, to);

    if (query.status) {
        builder = builder.eq("status", query.status);
    }

    if (query.department) {
        builder = builder.eq("department", query.department);
    }

    if (query.search) {
        builder = builder.or(`full_name.ilike.%${query.search}%,email.ilike.%${query.search}%,phone.ilike.%${query.search}%`);
    }

    const { data, error, count } = await builder;

    if (error) {
        throw new AppError(500, "MEMBERS_FETCH_FAILED", "Unable to load members.", error);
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

async function createMember(payload, actor) {
    await assertDepartmentsExist([payload.department], { activeOnly: true });

    const normalizedPhone = normalizeTanzaniaPhoneToE164(payload.phone, "MEMBER_PHONE_INVALID");
    const normalizedEmail = payload.email.trim().toLowerCase();
    await assertMemberUnique({ email: normalizedEmail, phone: normalizedPhone });

    const memberRoleId = await resolveRoleId("member");
    const { data: authResult, error: authError } = await adminClient.auth.admin.createUser({
        email: normalizedEmail,
        password: payload.temporary_password,
        email_confirm: true,
        phone: normalizedPhone,
        user_metadata: {
            full_name: payload.full_name
        }
    });

    if (authError || !authResult?.user) {
        throw new AppError(500, "MEMBER_AUTH_CREATE_FAILED", authError?.message || "Unable to create member login.");
    }

    try {
        const { data, error } = await adminClient
            .from("members")
            .insert({
                auth_user_id: authResult.user.id,
                full_name: payload.full_name,
                department: payload.department,
                phone: normalizedPhone,
                email: normalizedEmail,
                employment_type: payload.employment_type,
                status: payload.status === "inactive" ? "inactive" : "active"
            })
            .select("*")
            .single();

        if (error || !data) {
            throw new AppError(500, "MEMBER_CREATE_FAILED", "Unable to create member.", error);
        }

        const { error: authMetadataError } = await adminClient.auth.admin.updateUserById(authResult.user.id, {
            user_metadata: {
                full_name: data.full_name,
                member_id: data.id
            }
        });

        if (authMetadataError) {
            throw new AppError(500, "MEMBER_METADATA_UPDATE_FAILED", "Unable to attach member metadata to the login.", authMetadataError);
        }

        const { error: roleError } = await adminClient
            .from("user_roles")
            .upsert({
                user_id: authResult.user.id,
                role_id: memberRoleId
            }, { onConflict: "user_id,role_id" });

        if (roleError) {
            throw new AppError(500, "MEMBER_ROLE_ASSIGN_FAILED", "Unable to assign member role.", roleError);
        }

        await recordAuditLog({
            userId: actor.id,
            action: "MEMBER_CREATED",
            entity: "members",
            entityId: data.id,
            metadata: {
                department: data.department,
                employment_type: data.employment_type,
                status: data.status,
                email: data.email
            }
        });

        return data;
    } catch (error) {
        await adminClient
            .from("members")
            .delete()
            .eq("auth_user_id", authResult.user.id);
        await adminClient.auth.admin.deleteUser(authResult.user.id);
        throw error;
    }
}

async function updateMember(memberId, payload, actor) {
    const existingMember = await getMemberOrThrow(memberId);

    await assertDepartmentsExist([payload.department], { activeOnly: true });

    const normalizedPhone = normalizeTanzaniaPhoneToE164(payload.phone, "MEMBER_PHONE_INVALID");
    const normalizedEmail = payload.email.trim().toLowerCase();
    const temporaryPassword = payload.temporary_password?.trim();

    await assertMemberUnique({
        email: normalizedEmail,
        phone: normalizedPhone,
        excludeId: memberId
    });

    if (!existingMember.auth_user_id && payload.status === "active" && !temporaryPassword) {
        throw new AppError(
            400,
            "MEMBER_LOGIN_REQUIRED",
            "Temporary password is required to activate a member that does not yet have a login."
        );
    }

    const memberRoleId = !existingMember.auth_user_id && temporaryPassword ? await resolveRoleId("member") : null;
    let createdAuthUserId = null;
    let roleAssigned = false;
    let authUpdated = false;
    let memberUpdated = false;

    try {
        if (existingMember.auth_user_id) {
            const { error: authError } = await adminClient.auth.admin.updateUserById(existingMember.auth_user_id, {
                email: normalizedEmail,
                phone: normalizedPhone,
                user_metadata: {
                    full_name: payload.full_name,
                    member_id: existingMember.id
                }
            });

            if (authError) {
                throw new AppError(500, "MEMBER_AUTH_UPDATE_FAILED", authError.message || "Unable to update member login.");
            }

            authUpdated = true;
        } else if (temporaryPassword) {
            const { data: authResult, error: authError } = await adminClient.auth.admin.createUser({
                email: normalizedEmail,
                password: temporaryPassword,
                email_confirm: true,
                phone: normalizedPhone,
                user_metadata: {
                    full_name: payload.full_name
                }
            });

            if (authError || !authResult?.user) {
                throw new AppError(500, "MEMBER_AUTH_CREATE_FAILED", authError?.message || "Unable to create member login.");
            }

            createdAuthUserId = authResult.user.id;

            const { error: roleError } = await adminClient
                .from("user_roles")
                .upsert({
                    user_id: createdAuthUserId,
                    role_id: memberRoleId
                }, { onConflict: "user_id,role_id" });

            if (roleError) {
                throw new AppError(500, "MEMBER_ROLE_ASSIGN_FAILED", "Unable to assign member role.", roleError);
            }

            roleAssigned = true;
        }

        const nextStatus = resolveMemberStatus(payload.status, Boolean(existingMember.auth_user_id || createdAuthUserId));
        const { data, error } = await adminClient
            .from("members")
            .update({
                auth_user_id: createdAuthUserId || existingMember.auth_user_id,
                full_name: payload.full_name,
                department: payload.department,
                phone: normalizedPhone,
                email: normalizedEmail,
                employment_type: payload.employment_type,
                status: nextStatus,
                updated_at: new Date().toISOString()
            })
            .eq("id", memberId)
            .select("*")
            .single();

        if (error || !data) {
            throw new AppError(500, "MEMBER_UPDATE_FAILED", "Unable to update member.", error);
        }

        memberUpdated = true;

        if (createdAuthUserId) {
            const { error: metadataError } = await adminClient.auth.admin.updateUserById(createdAuthUserId, {
                user_metadata: {
                    full_name: data.full_name,
                    member_id: data.id
                }
            });

            if (metadataError) {
                throw new AppError(500, "MEMBER_METADATA_UPDATE_FAILED", "Unable to attach member metadata to the login.", metadataError);
            }
        }

        await recordAuditLog({
            userId: actor.id,
            action: "MEMBER_UPDATED",
            entity: "members",
            entityId: data.id,
            metadata: {
                department: data.department,
                employment_type: data.employment_type,
                status: data.status,
                email: data.email,
                login_provisioned: Boolean(createdAuthUserId)
            }
        });

        return data;
    } catch (error) {
        if (memberUpdated) {
            await adminClient
                .from("members")
                .update({
                    auth_user_id: existingMember.auth_user_id,
                    full_name: existingMember.full_name,
                    department: existingMember.department,
                    phone: existingMember.phone,
                    email: existingMember.email,
                    employment_type: existingMember.employment_type,
                    status: existingMember.status,
                    updated_at: existingMember.updated_at || new Date().toISOString()
                })
                .eq("id", memberId);
        }

        if (createdAuthUserId) {
            if (roleAssigned && memberRoleId) {
                await adminClient
                    .from("user_roles")
                    .delete()
                    .eq("user_id", createdAuthUserId)
                    .eq("role_id", memberRoleId);
            }

            await adminClient.auth.admin.deleteUser(createdAuthUserId);
        } else if (authUpdated && existingMember.auth_user_id) {
            await adminClient.auth.admin.updateUserById(existingMember.auth_user_id, {
                email: existingMember.email,
                phone: existingMember.phone,
                user_metadata: {
                    full_name: existingMember.full_name,
                    member_id: existingMember.id
                }
            });
        }

        throw error;
    }
}

async function updateMemberStatus(memberId, payload, actor) {
    const existingMember = await getMemberOrThrow(memberId);

    if (!existingMember.auth_user_id && payload.status === "active") {
        throw new AppError(
            400,
            "MEMBER_LOGIN_REQUIRED",
            "This member does not have a login yet. Edit the record and set a temporary password first."
        );
    }

    const { data, error } = await adminClient
        .from("members")
        .update({
            status: resolveMemberStatus(payload.status, Boolean(existingMember.auth_user_id)),
            updated_at: new Date().toISOString()
        })
        .eq("id", memberId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "MEMBER_STATUS_UPDATE_FAILED", "Unable to update member status.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "MEMBER_STATUS_UPDATED",
        entity: "members",
        entityId: memberId,
        metadata: { status: payload.status }
    });

    return data;
}

async function updateOwnMemberProfile(payload, actor) {
    if (!actor.member?.id) {
        throw new AppError(404, "MEMBER_NOT_FOUND", "Member profile was not found for the current session.");
    }

    const existingMember = await getMemberOrThrow(actor.member.id);
    const normalizedPhone = normalizeTanzaniaPhoneToE164(payload.phone, "MEMBER_PHONE_INVALID");

    await assertMemberUnique({
        email: existingMember.email,
        phone: normalizedPhone,
        excludeId: existingMember.id
    });

    if (existingMember.auth_user_id) {
        const { error: authError } = await adminClient.auth.admin.updateUserById(existingMember.auth_user_id, {
            phone: normalizedPhone,
            user_metadata: {
                full_name: payload.full_name.trim(),
                member_id: existingMember.id
            }
        });

        if (authError) {
            throw new AppError(500, "MEMBER_AUTH_UPDATE_FAILED", authError.message || "Unable to update member login.");
        }
    }

    const { data, error } = await adminClient
        .from("members")
        .update({
            full_name: payload.full_name.trim(),
            phone: normalizedPhone,
            updated_at: new Date().toISOString()
        })
        .eq("id", existingMember.id)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "MEMBER_PROFILE_UPDATE_FAILED", "Unable to update member profile.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "MEMBER_PROFILE_UPDATED",
        entity: "members",
        entityId: data.id,
        metadata: {
            full_name: data.full_name,
            phone: data.phone
        }
    });

    return data;
}

module.exports = {
    listMembers,
    createMember,
    updateMember,
    updateMemberStatus,
    updateOwnMemberProfile
};
