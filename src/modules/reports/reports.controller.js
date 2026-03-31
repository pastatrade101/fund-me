const asyncHandler = require("../../utils/async-handler");
const reportService = require("./reports.service");

const dashboardSummary = asyncHandler(async (req, res) => {
    const data = await reportService.getDashboardSummary();
    res.json({ data });
});

const eventSummary = asyncHandler(async (req, res) => {
    const data = await reportService.getEventSummary(req.validated.query);
    res.json({ data });
});

const memberHistory = asyncHandler(async (req, res) => {
    const data = await reportService.getMemberHistory(req.validated.query);
    res.json({ data });
});

const outstanding = asyncHandler(async (req, res) => {
    const data = await reportService.getOutstandingContributions(req.validated.query);
    res.json({ data });
});

const departmentParticipation = asyncHandler(async (req, res) => {
    const data = await reportService.getDepartmentParticipation(req.validated.query);
    res.json({ data });
});

const yearlySummary = asyncHandler(async (req, res) => {
    const data = await reportService.getYearlyContributionSummary(req.validated.query);
    res.json({ data });
});

const exportPdf = asyncHandler(async (req, res) => {
    const result = await reportService.exportReportPdf(req.validated.query);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.send(result.buffer);
});

module.exports = {
    dashboardSummary,
    eventSummary,
    memberHistory,
    outstanding,
    departmentParticipation,
    yearlySummary,
    exportPdf
};
