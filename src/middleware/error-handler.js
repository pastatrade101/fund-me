const AppError = require("../utils/app-error");

module.exports = (error, req, res, next) => {
    const normalizedError = error instanceof AppError
        ? error
        : new AppError(500, "INTERNAL_SERVER_ERROR", "An unexpected error occurred.");

    console.error({
        requestId: req.id,
        code: normalizedError.code,
        message: normalizedError.message,
        details: normalizedError.details,
        error: error instanceof AppError ? undefined : error
    });

    res.status(normalizedError.statusCode).json({
        error: {
            code: normalizedError.code,
            message: normalizedError.message,
            details: normalizedError.details,
            requestId: req.id
        }
    });
};
