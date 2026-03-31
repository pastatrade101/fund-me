const policyEventTypes = ["funeral", "wedding", "medical_emergency"];
const employmentTypeValues = ["permanent", "contract", "intern"];
const familyRelationValues = ["member", "spouse", "parent", "child"];

function normalizeEmploymentTypes(values = []) {
    return Array.from(new Set(values.filter((value) => employmentTypeValues.includes(value))));
}

function deriveEligibilityRule(eligibleEmploymentTypes = []) {
    const normalized = normalizeEmploymentTypes(eligibleEmploymentTypes);

    if (
        normalized.length === employmentTypeValues.length &&
        employmentTypeValues.every((value) => normalized.includes(value))
    ) {
        return "all_staff";
    }

    if (normalized.length === 1 && normalized[0] === "permanent") {
        return "permanent_staff";
    }

    return "custom_rules";
}

module.exports = {
    policyEventTypes,
    employmentTypeValues,
    familyRelationValues,
    normalizeEmploymentTypes,
    deriveEligibilityRule
};
