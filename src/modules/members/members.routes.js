const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const memberController = require("./members.controller");
const {
    listMembersQuerySchema,
    createMemberSchema,
    updateMemberSchema,
    updateMemberStatusSchema,
    updateOwnMemberProfileSchema,
    memberIdParamSchema
} = require("./members.schemas");

const router = express.Router();

router.use(auth);

router.patch("/me/profile", authorize("member"), validate({ body: updateOwnMemberProfileSchema }), memberController.updateOwnMemberProfile);
router.get("/", authorize("fund_manager"), validate({ query: listMembersQuerySchema }), memberController.listMembers);
router.post("/", authorize("fund_manager"), validate({ body: createMemberSchema }), memberController.createMember);
router.patch("/:id", authorize("fund_manager"), validate({ params: memberIdParamSchema, body: updateMemberSchema }), memberController.updateMember);
router.patch("/:id/status", authorize("fund_manager"), validate({ params: memberIdParamSchema, body: updateMemberStatusSchema }), memberController.updateMemberStatus);

module.exports = router;
