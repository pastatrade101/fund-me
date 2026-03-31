const { adminClient } = require("../config/supabase");
const AppError = require("../utils/app-error");

function toAmount(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : 0;
}

function roundMoney(value) {
    return Number(toAmount(value).toFixed(2));
}

function normalizePaymentFeeSettings(row) {
    if (!row) {
        return null;
    }

    return {
        ...row,
        platform_fee_percentage: roundMoney(row.platform_fee_percentage),
        gateway_fee_percentage: roundMoney(row.gateway_fee_percentage),
        gateway_flat_fee: roundMoney(row.gateway_flat_fee),
        minimum_contribution_amount: roundMoney(row.minimum_contribution_amount)
    };
}

async function getActivePaymentFeeSettings({ required = true } = {}) {
    const { data, error } = await adminClient
        .from("payment_fee_settings")
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

    if (error) {
        throw new AppError(500, "PAYMENT_FEE_SETTINGS_FETCH_FAILED", "Unable to load payment fee settings.", error);
    }

    if (!data) {
        if (!required) {
            return null;
        }

        throw new AppError(500, "PAYMENT_FEE_SETTINGS_MISSING", "Active payment fee settings are not configured.");
    }

    return normalizePaymentFeeSettings(data);
}

function formatMinimumContributionMessage(minimumContributionAmount) {
    return `Minimum contribution is TSh ${Math.round(toAmount(minimumContributionAmount)).toLocaleString()} due to mobile money processing costs.`;
}

function calculateContributionPaymentAmounts(contributionAmount, settings) {
    const normalizedContributionAmount = roundMoney(contributionAmount);
    const feeSettings = normalizePaymentFeeSettings(settings);

    if (normalizedContributionAmount <= 0) {
        return {
            contribution_amount: 0,
            platform_fee: 0,
            gateway_fee: 0,
            gross_amount: 0,
            net_amount: 0,
            total_to_pay: 0,
            minimum_contribution_amount: feeSettings?.minimum_contribution_amount || 0,
            minimum_amount_met: false
        };
    }

    const platformFee = roundMoney(
        (normalizedContributionAmount * feeSettings.platform_fee_percentage) / 100
    );
    const gatewayFee = roundMoney(
        ((normalizedContributionAmount * feeSettings.gateway_fee_percentage) / 100) + feeSettings.gateway_flat_fee
    );
    const grossAmount = roundMoney(normalizedContributionAmount + platformFee + gatewayFee);
    const minimumAmountMet = normalizedContributionAmount >= feeSettings.minimum_contribution_amount;

    return {
        contribution_amount: normalizedContributionAmount,
        platform_fee: platformFee,
        gateway_fee: gatewayFee,
        gross_amount: grossAmount,
        net_amount: normalizedContributionAmount,
        total_to_pay: grossAmount,
        minimum_contribution_amount: feeSettings.minimum_contribution_amount,
        minimum_amount_met: minimumAmountMet,
        minimum_amount_message: minimumAmountMet
            ? null
            : formatMinimumContributionMessage(feeSettings.minimum_contribution_amount)
    };
}

module.exports = {
    calculateContributionPaymentAmounts,
    formatMinimumContributionMessage,
    getActivePaymentFeeSettings,
    normalizePaymentFeeSettings,
    roundMoney,
    toAmount
};
