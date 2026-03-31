const asyncHandler = require("../../utils/async-handler");
const contributionService = require("./contributions.service");

const listContributions = asyncHandler(async (req, res) => {
    const result = await contributionService.listContributions(req.validated.query, req.user);
    res.json({ data: result });
});

const payContribution = asyncHandler(async (req, res) => {
    const result = await contributionService.payContribution(req.validated.body, req.user);
    res.json({ data: result });
});

const waiveContribution = asyncHandler(async (req, res) => {
    const result = await contributionService.waiveContribution(req.validated.params.id, req.validated.body, req.user);
    res.json({ data: result });
});

module.exports = {
    listContributions,
    payContribution,
    waiveContribution
};
