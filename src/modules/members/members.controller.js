const asyncHandler = require("../../utils/async-handler");
const memberService = require("./members.service");

const listMembers = asyncHandler(async (req, res) => {
    const result = await memberService.listMembers(req.validated.query);
    res.json({ data: result });
});

const createMember = asyncHandler(async (req, res) => {
    const result = await memberService.createMember(req.validated.body, req.user);
    res.status(201).json({ data: result });
});

const updateMember = asyncHandler(async (req, res) => {
    const result = await memberService.updateMember(req.validated.params.id, req.validated.body, req.user);
    res.json({ data: result });
});

const updateMemberStatus = asyncHandler(async (req, res) => {
    const result = await memberService.updateMemberStatus(req.validated.params.id, req.validated.body, req.user);
    res.json({ data: result });
});

const updateOwnMemberProfile = asyncHandler(async (req, res) => {
    const result = await memberService.updateOwnMemberProfile(req.validated.body, req.user);
    res.json({ data: result });
});

module.exports = {
    listMembers,
    createMember,
    updateMember,
    updateMemberStatus,
    updateOwnMemberProfile
};
