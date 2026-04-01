const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const reportController = require("./reports.controller");
const { reportExportQuerySchema, reportFilterSchema } = require("./reports.schemas");

const router = express.Router();

router.use(auth);

router.get("/dashboard", authorize("admin", "fund_manager"), reportController.dashboardSummary);
router.get("/event-summary", authorize("admin", "fund_manager"), validate({ query: reportFilterSchema }), reportController.eventSummary);
router.get("/member-history", authorize("admin", "fund_manager"), validate({ query: reportFilterSchema }), reportController.memberHistory);
router.get("/outstanding", authorize("admin", "fund_manager"), validate({ query: reportFilterSchema }), reportController.outstanding);
router.get("/department-participation", authorize("admin", "fund_manager"), validate({ query: reportFilterSchema }), reportController.departmentParticipation);
router.get("/yearly-summary", authorize("admin", "fund_manager"), validate({ query: reportFilterSchema }), reportController.yearlySummary);
router.get("/export/pdf", authorize("admin", "fund_manager"), validate({ query: reportExportQuerySchema }), reportController.exportPdf);

module.exports = router;
