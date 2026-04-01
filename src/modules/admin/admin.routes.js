const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const adminController = require("./admin.controller");
const { platformFeeSettingsBodySchema } = require("./admin.schemas");

const router = express.Router();

router.use(auth);

router.get("/governance", authorize("admin"), adminController.getGovernanceOverview);
router.get("/platform-fee", authorize("admin", "fund_manager", "member"), adminController.getPlatformFeeSettings);
router.post("/platform-fee", authorize("admin"), validate({ body: platformFeeSettingsBodySchema }), adminController.savePlatformFeeSettings);

module.exports = router;
