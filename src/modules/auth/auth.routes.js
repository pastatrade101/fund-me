const express = require("express");

const authController = require("./auth.controller");
const authMiddleware = require("../../middleware/auth");
const validate = require("../../middleware/validate");
const {
    loginSchema,
    forgotPasswordSchema,
    resetPasswordSchema,
    completeSignupSchema
} = require("./auth.schemas");

const router = express.Router();

router.post("/login", validate({ body: loginSchema }), authController.login);
router.post("/forgot-password", validate({ body: forgotPasswordSchema }), authController.forgotPassword);
router.post("/reset-password", validate({ body: resetPasswordSchema }), authController.resetPassword);
router.post("/complete-signup", validate({ body: completeSignupSchema }), authController.completeSignup);
router.get("/me", authMiddleware, authController.me);

module.exports = router;
