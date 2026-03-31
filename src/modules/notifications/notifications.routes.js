const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const notificationController = require("./notifications.controller");
const { notificationActivityQuerySchema } = require("./notifications.schemas");

const router = express.Router();

router.use(auth);
router.get("/activity", authorize("fund_manager"), validate({ query: notificationActivityQuerySchema }), notificationController.recentActivity);

module.exports = router;
