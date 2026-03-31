const asyncHandler = require("../../utils/async-handler");
const departmentService = require("./departments.service");

const listDepartments = asyncHandler(async (req, res) => {
    const data = await departmentService.listDepartments(req.validated.query);
    res.json({ data });
});

const createDepartment = asyncHandler(async (req, res) => {
    const data = await departmentService.createDepartment(req.validated.body, req.user);
    res.status(201).json({ data });
});

const updateDepartmentStatus = asyncHandler(async (req, res) => {
    const data = await departmentService.updateDepartmentStatus(req.validated.params.id, req.validated.body, req.user);
    res.json({ data });
});

module.exports = {
    listDepartments,
    createDepartment,
    updateDepartmentStatus
};
