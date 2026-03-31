const AppError = require("../utils/app-error");

module.exports = function authorize(...allowedRoles) {
    return (req, res, next) => {
        const roles = req.user?.roles || [];

        if (!roles.some((role) => allowedRoles.includes(role))) {
            return next(new AppError(403, "ROLE_FORBIDDEN", "You do not have permission to perform this action.", {
                requiredRoles: allowedRoles,
                actualRoles: roles
            }));
        }

        return next();
    };
};
