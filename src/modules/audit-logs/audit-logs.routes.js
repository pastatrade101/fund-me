const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const auditLogController = require("./audit-logs.controller");
const { listAuditLogsQuerySchema } = require("./audit-logs.schemas");

const router = express.Router();

router.use(auth);
router.use(authorize("admin"));

router.get("/", validate({ query: listAuditLogsQuerySchema }), auditLogController.listAuditLogs);
router.get("/summary", auditLogController.getAuditLogSummary);

module.exports = router;
