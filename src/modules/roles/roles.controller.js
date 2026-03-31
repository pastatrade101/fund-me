const asyncHandler = require("../../utils/async-handler");
const roleService = require("./roles.service");

const listRoles = asyncHandler(async (req, res) => {
    const roles = await roleService.listRoles();
    res.json({ data: roles });
});

const assignRole = asyncHandler(async (req, res) => {
    const result = await roleService.assignRole(req.validated.body, req.user);
    res.status(201).json({ data: result });
});

module.exports = {
    listRoles,
    assignRole
};
