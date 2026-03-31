const asyncHandler = require("../../utils/async-handler");
const adminService = require("./admin.service");

const getPlatformFeeSettings = asyncHandler(async (req, res) => {
    const data = await adminService.getPlatformFeeSettings(req.user);
    res.json({ data });
});

const savePlatformFeeSettings = asyncHandler(async (req, res) => {
    const data = await adminService.savePlatformFeeSettings(req.validated.body, req.user);
    res.status(201).json({ data });
});

module.exports = {
    getPlatformFeeSettings,
    savePlatformFeeSettings
};
