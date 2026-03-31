const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const contributionController = require("./contributions.controller");
const {
    listContributionsQuerySchema,
    contributionIdParamSchema,
    memberPayContributionSchema,
    waiveContributionSchema
} = require("./contributions.schemas");

const router = express.Router();

router.use(auth);

router.get("/", authorize("fund_manager", "member"), validate({ query: listContributionsQuerySchema }), contributionController.listContributions);
router.post("/pay", authorize("member"), validate({ body: memberPayContributionSchema }), contributionController.payContribution);
router.post("/:id/waive", authorize("fund_manager"), validate({ params: contributionIdParamSchema, body: waiveContributionSchema }), contributionController.waiveContribution);

module.exports = router;
