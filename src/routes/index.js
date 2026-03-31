const express = require("express");

const authRoutes = require("../modules/auth/auth.routes");
const staffRoutes = require("../modules/staff/staff.routes");
const departmentRoutes = require("../modules/departments/departments.routes");
const memberRoutes = require("../modules/members/members.routes");
const roleRoutes = require("../modules/roles/roles.routes");
const adminRoutes = require("../modules/admin/admin.routes");
const policyRoutes = require("../modules/policies/policies.routes");
const eventRoutes = require("../modules/events/events.routes");
const contributionRoutes = require("../modules/contributions/contributions.routes");
const contributionPaymentRoutes = require("../modules/contribution-payments/contribution-payments.routes");
const reportRoutes = require("../modules/reports/reports.routes");
const notificationRoutes = require("../modules/notifications/notifications.routes");
const auditLogRoutes = require("../modules/audit-logs/audit-logs.routes");

const router = express.Router();

router.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "fund-me-api",
        timestamp: new Date().toISOString()
    });
});

router.use("/auth", authRoutes);
router.use("/staff", staffRoutes);
router.use("/departments", departmentRoutes);
router.use("/members", memberRoutes);
router.use("/roles", roleRoutes);
router.use("/admin", adminRoutes);
router.use("/policies", policyRoutes);
router.use("/events", eventRoutes);
router.use("/contributions", contributionRoutes);
router.use("/contribution-payments", contributionPaymentRoutes);
router.use("/reports", reportRoutes);
router.use("/notifications", notificationRoutes);
router.use("/audit-logs", auditLogRoutes);

module.exports = router;
