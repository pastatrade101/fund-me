const { adminClient } = require("../../config/supabase");
const { recordAuditLog } = require("../../services/audit.service");
const AppError = require("../../utils/app-error");

function normalizeDepartmentName(name) {
    return name.trim().replace(/\s+/g, " ");
}

async function listDepartments(query = {}) {
    let builder = adminClient
        .from("departments")
        .select("*")
        .order("name", { ascending: true });

    if (query.status) {
        builder = builder.eq("status", query.status);
    }

    if (query.search) {
        builder = builder.ilike("name", `%${query.search}%`);
    }

    const { data, error } = await builder;

    if (error) {
        throw new AppError(500, "DEPARTMENTS_FETCH_FAILED", "Unable to load departments.", error);
    }

    return data || [];
}

async function assertDepartmentsExist(names, options = {}) {
    const uniqueNames = Array.from(new Set((names || []).map((name) => normalizeDepartmentName(name)).filter(Boolean)));

    if (!uniqueNames.length) {
        return [];
    }

    let builder = adminClient
        .from("departments")
        .select("id, name, status")
        .in("name", uniqueNames);

    if (options.activeOnly) {
        builder = builder.eq("status", "active");
    }

    const { data, error } = await builder;

    if (error) {
        throw new AppError(500, "DEPARTMENT_VALIDATION_FAILED", "Unable to validate departments.", error);
    }

    const rows = data || [];
    const matchedNames = new Set(rows.map((row) => row.name));
    const missing = uniqueNames.filter((name) => !matchedNames.has(name));

    if (missing.length) {
        throw new AppError(400, "DEPARTMENT_NOT_FOUND", `These departments are not available: ${missing.join(", ")}.`);
    }

    return rows;
}

async function createDepartment(payload, actor) {
    const normalizedName = normalizeDepartmentName(payload.name);

    const { data: existing, error: existingError } = await adminClient
        .from("departments")
        .select("id")
        .ilike("name", normalizedName)
        .limit(1);

    if (existingError) {
        throw new AppError(500, "DEPARTMENT_DUPLICATE_CHECK_FAILED", "Unable to validate department uniqueness.", existingError);
    }

    if ((existing || []).length) {
        throw new AppError(409, "DEPARTMENT_ALREADY_EXISTS", "A department with this name already exists.");
    }

    const { data, error } = await adminClient
        .from("departments")
        .insert({
            name: normalizedName,
            status: payload.status,
            created_by: actor.id
        })
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "DEPARTMENT_CREATE_FAILED", "Unable to create department.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "DEPARTMENT_CREATED",
        entity: "departments",
        entityId: data.id,
        metadata: {
            name: data.name,
            status: data.status
        }
    });

    return data;
}

async function updateDepartmentStatus(departmentId, payload, actor) {
    const { data, error } = await adminClient
        .from("departments")
        .update({
            status: payload.status,
            updated_at: new Date().toISOString()
        })
        .eq("id", departmentId)
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "DEPARTMENT_STATUS_UPDATE_FAILED", "Unable to update department status.", error);
    }

    await recordAuditLog({
        userId: actor.id,
        action: "DEPARTMENT_STATUS_UPDATED",
        entity: "departments",
        entityId: departmentId,
        metadata: {
            name: data.name,
            status: data.status
        }
    });

    return data;
}

module.exports = {
    listDepartments,
    assertDepartmentsExist,
    createDepartment,
    updateDepartmentStatus
};
