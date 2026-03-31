const asyncHandler = require("../../utils/async-handler");
const auditLogService = require("./audit-logs.service");

const listAuditLogs = asyncHandler(async (req, res) => {
    const data = await auditLogService.listAuditLogs(req.validated.query);
    res.json({ data });
});

const getAuditLogSummary = asyncHandler(async (req, res) => {
    const data = await auditLogService.getAuditLogSummary();
    res.json({ data });
});

module.exports = {
    listAuditLogs,
    getAuditLogSummary
};
