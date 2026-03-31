const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const roleController = require("./roles.controller");
const { assignRoleSchema } = require("./roles.schemas");

const router = express.Router();

router.use(auth);
router.get("/", authorize("admin"), roleController.listRoles);
router.post("/assign", authorize("admin"), validate({ body: assignRoleSchema }), roleController.assignRole);

module.exports = router;
