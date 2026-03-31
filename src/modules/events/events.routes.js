const express = require("express");

const auth = require("../../middleware/auth");
const authorize = require("../../middleware/authorize");
const validate = require("../../middleware/validate");
const eventController = require("./events.controller");
const { listEventsQuerySchema, previewEventSchema, createEventSchema, updateEventSchema, eventIdParamSchema } = require("./events.schemas");

const router = express.Router();

router.use(auth);

router.get("/", authorize("fund_manager", "member"), validate({ query: listEventsQuerySchema }), eventController.listEvents);
router.post("/preview", authorize("fund_manager"), validate({ body: previewEventSchema }), eventController.previewEvent);
router.post("/", authorize("fund_manager"), validate({ body: createEventSchema }), eventController.createEvent);
router.patch("/:id", authorize("fund_manager"), validate({ params: eventIdParamSchema, body: updateEventSchema }), eventController.updateEvent);
router.delete("/:id", authorize("fund_manager"), validate({ params: eventIdParamSchema }), eventController.deleteEvent);
router.get("/:id/finance", authorize("fund_manager"), validate({ params: eventIdParamSchema }), eventController.getEventFinance);
router.get("/:id/financial-summary", authorize("fund_manager"), validate({ params: eventIdParamSchema }), eventController.getEventFinancialSummary);
router.get("/:id", authorize("fund_manager", "member"), validate({ params: eventIdParamSchema }), eventController.getEventDetail);
router.get("/:id/contributions", authorize("fund_manager"), validate({ params: eventIdParamSchema }), eventController.getEventContributions);
router.post("/:id/close", authorize("fund_manager"), validate({ params: eventIdParamSchema }), eventController.closeEvent);

module.exports = router;
