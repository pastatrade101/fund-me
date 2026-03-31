const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const policyController = require("./policies.controller");
const { listPoliciesQuerySchema, createPolicySchema, updatePolicySchema, policyIdParamSchema } = require("./policies.schemas");

const router = express.Router();

router.use(auth);
router.get("/", authorize("fund_manager"), validate({ query: listPoliciesQuerySchema }), policyController.listPolicies);
router.get("/:id", authorize("fund_manager"), validate({ params: policyIdParamSchema }), policyController.getPolicy);
router.post("/", authorize("fund_manager"), validate({ body: createPolicySchema }), policyController.createPolicy);
router.patch("/:id", authorize("fund_manager"), validate({ params: policyIdParamSchema, body: updatePolicySchema }), policyController.updatePolicy);
router.post("/:id/deactivate", authorize("fund_manager"), validate({ params: policyIdParamSchema }), policyController.deactivatePolicy);

module.exports = router;
