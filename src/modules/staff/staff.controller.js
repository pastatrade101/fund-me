const asyncHandler = require("../../utils/async-handler");
const staffService = require("./staff.service");

const listStaff = asyncHandler(async (req, res) => {
    const data = await staffService.listStaff(req.validated.query);
    res.json({ data });
});

const getStaffSummary = asyncHandler(async (req, res) => {
    const data = await staffService.getStaffSummary();
    res.json({ data });
});

const createStaff = asyncHandler(async (req, res) => {
    const data = await staffService.createStaff(req.validated.body, req.user);
    res.status(201).json({ data });
});

const updateStaffStatus = asyncHandler(async (req, res) => {
    const data = await staffService.updateStaffStatus(req.validated.params.id, req.validated.body, req.user);
    res.json({ data });
});

module.exports = {
    listStaff,
    getStaffSummary,
    createStaff,
    updateStaffStatus
};
