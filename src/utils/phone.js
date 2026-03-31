const AppError = require("./app-error");

function normalizeTanzaniaPhoneToE164(rawValue, errorCode = "PHONE_INVALID") {
    const input = String(rawValue || "").trim();

    if (!input) {
        throw new AppError(400, errorCode, "Phone number is required.");
    }

    const hasLeadingPlus = input.startsWith("+");
    const digitsOnly = input.replace(/\D/g, "");

    let normalizedDigits = digitsOnly;

    if (hasLeadingPlus) {
        normalizedDigits = digitsOnly;
    } else if (/^0\d{9}$/.test(digitsOnly)) {
        normalizedDigits = `255${digitsOnly.slice(1)}`;
    } else if (/^[67]\d{8}$/.test(digitsOnly)) {
        normalizedDigits = `255${digitsOnly}`;
    } else if (/^255[67]\d{8}$/.test(digitsOnly)) {
        normalizedDigits = digitsOnly;
    }

    if (!/^255[67]\d{8}$/.test(normalizedDigits)) {
        throw new AppError(
            400,
            errorCode,
            "Phone number must be a valid Tanzania mobile number like 0712345678 or +255712345678."
        );
    }

    return `+${normalizedDigits}`;
}

module.exports = {
    normalizeTanzaniaPhoneToE164
};
