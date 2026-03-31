const asyncHandler = require("../../utils/async-handler");
const eventService = require("./events.service");

const listEvents = asyncHandler(async (req, res) => {
    const result = await eventService.listEvents(req.validated.query, req.user);
    res.json({ data: result });
});

const previewEvent = asyncHandler(async (req, res) => {
    const result = await eventService.previewEvent(req.validated.body, req.user);
    res.json({ data: result });
});

const createEvent = asyncHandler(async (req, res) => {
    const result = await eventService.createEvent(req.validated.body, req.user);
    res.status(201).json({ data: result });
});

const updateEvent = asyncHandler(async (req, res) => {
    const result = await eventService.updateEvent(req.validated.params.id, req.validated.body, req.user);
    res.json({ data: result });
});

const deleteEvent = asyncHandler(async (req, res) => {
    const result = await eventService.deleteEvent(req.validated.params.id, req.user);
    res.json({ data: result });
});

const getEventDetail = asyncHandler(async (req, res) => {
    const result = await eventService.getEventDetail(req.validated.params.id, req.user);
    res.json({ data: result });
});

const getEventFinancialSummary = asyncHandler(async (req, res) => {
    const result = await eventService.getEventFinancialSummary(req.validated.params.id);
    res.json({ data: result });
});

const getEventFinance = asyncHandler(async (req, res) => {
    const result = await eventService.getEventFinance(req.validated.params.id);
    res.json({ data: result });
});

const getEventContributions = asyncHandler(async (req, res) => {
    const result = await eventService.getEventContributions(req.validated.params.id);
    res.json({ data: result });
});

const closeEvent = asyncHandler(async (req, res) => {
    const result = await eventService.closeEvent(req.validated.params.id, req.user);
    res.json({ data: result });
});

module.exports = {
    listEvents,
    previewEvent,
    createEvent,
    updateEvent,
    deleteEvent,
    getEventDetail,
    getEventFinance,
    getEventFinancialSummary,
    getEventContributions,
    closeEvent
};
