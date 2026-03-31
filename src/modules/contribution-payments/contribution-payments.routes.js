const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const contributionPaymentController = require("./contribution-payments.controller");
const {
    latestContributionPaymentOrderQuerySchema,
    contributionPaymentOrderIdParamSchema
} = require("./contribution-payments.schemas");

const router = express.Router();

router.use(auth);

router.get("/latest", authorize("member"), validate({ query: latestContributionPaymentOrderQuerySchema }), contributionPaymentController.getLatestContributionPaymentOrder);
router.get("/orders/:id/status", authorize("member", "fund_manager"), validate({ params: contributionPaymentOrderIdParamSchema }), contributionPaymentController.getContributionPaymentOrderStatus);

module.exports = router;
