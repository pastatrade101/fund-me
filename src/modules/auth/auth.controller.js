const asyncHandler = require("../../utils/async-handler");
const authService = require("./auth.service");

const login = asyncHandler(async (req, res) => {
    const result = await authService.login(req.validated.body);
    res.json({ data: result });
});

const forgotPassword = asyncHandler(async (req, res) => {
    const result = await authService.forgotPassword(req.validated.body);
    res.status(202).json({ data: result });
});

const resetPassword = asyncHandler(async (req, res) => {
    const result = await authService.resetPassword(req.validated.body);
    res.json({ data: result });
});

const completeSignup = asyncHandler(async (req, res) => {
    const result = await authService.completeMemberSignup(req.validated.body);
    res.status(201).json({ data: result });
});

const me = asyncHandler(async (req, res) => {
    const result = await authService.getCurrentUserProfile(req.user);
    res.json({ data: result });
});

module.exports = {
    login,
    forgotPassword,
    resetPassword,
    completeSignup,
    me
};
