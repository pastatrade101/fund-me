const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const departmentController = require("./departments.controller");
const {
    listDepartmentsQuerySchema,
    createDepartmentSchema,
    updateDepartmentStatusSchema,
    departmentIdParamSchema
} = require("./departments.schemas");

const router = express.Router();

router.use(auth);

router.get("/", authorize("admin", "fund_manager"), validate({ query: listDepartmentsQuerySchema }), departmentController.listDepartments);
router.post("/", authorize("admin"), validate({ body: createDepartmentSchema }), departmentController.createDepartment);
router.patch("/:id/status", authorize("admin"), validate({ params: departmentIdParamSchema, body: updateDepartmentStatusSchema }), departmentController.updateDepartmentStatus);

module.exports = router;
