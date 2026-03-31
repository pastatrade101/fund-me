const AppError = require("../utils/app-error");

module.exports = function validate(schemaMap) {
    return (req, res, next) => {
        try {
            const validated = {};

            if (schemaMap.body) {
                validated.body = schemaMap.body.parse(req.body);
            }

            if (schemaMap.query) {
                validated.query = schemaMap.query.parse(req.query);
            }

            if (schemaMap.params) {
                validated.params = schemaMap.params.parse(req.params);
            }

            req.validated = validated;
            next();
        } catch (error) {
            next(new AppError(400, "VALIDATION_ERROR", "Request validation failed.", {
                issues: error?.flatten ? error.flatten() : error?.issues || null
            }));
        }
    };
};
