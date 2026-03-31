const { randomUUID } = require("crypto");

module.exports = (req, res, next) => {
    req.id = req.header("x-request-id") || randomUUID();
    res.setHeader("x-request-id", req.id);
    next();
};
