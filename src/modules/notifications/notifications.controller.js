const asyncHandler = require("../../utils/async-handler");
const notificationService = require("./notifications.service");

const recentActivity = asyncHandler(async (req, res) => {
    const data = await notificationService.getRecentActivity(req.validated.query);
    res.json({ data });
});

module.exports = {
    recentActivity
};
