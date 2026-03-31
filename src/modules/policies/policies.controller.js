const asyncHandler = require("../../utils/async-handler");
const policyService = require("./policies.service");

const listPolicies = asyncHandler(async (req, res) => {
    const result = await policyService.listPolicies(req.validated.query);
    res.json({ data: result });
});

const getPolicy = asyncHandler(async (req, res) => {
    const result = await policyService.getPolicyById(req.validated.params.id);
    res.json({ data: result });
});

const createPolicy = asyncHandler(async (req, res) => {
    const result = await policyService.createPolicy(req.validated.body, req.user);
    res.status(201).json({ data: result });
});

const updatePolicy = asyncHandler(async (req, res) => {
    const result = await policyService.updatePolicy(req.validated.params.id, req.validated.body, req.user);
    res.json({ data: result });
});

const deactivatePolicy = asyncHandler(async (req, res) => {
    const result = await policyService.deactivatePolicy(req.validated.params.id, req.user);
    res.json({ data: result });
});

module.exports = {
    listPolicies,
    getPolicy,
    createPolicy,
    updatePolicy,
    deactivatePolicy
};
