const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const staffController = require("./staff.controller");
const {
    listStaffQuerySchema,
    createStaffSchema,
    updateStaffStatusSchema,
    staffIdParamSchema
} = require("./staff.schemas");

const router = express.Router();

router.use(auth);
router.use(authorize("admin"));

router.get("/", validate({ query: listStaffQuerySchema }), staffController.listStaff);
router.get("/summary", staffController.getStaffSummary);
router.post("/", validate({ body: createStaffSchema }), staffController.createStaff);
router.patch("/:id/status", validate({ params: staffIdParamSchema, body: updateStaffStatusSchema }), staffController.updateStaffStatus);

module.exports = router;
