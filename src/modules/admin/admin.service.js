const { adminClient } = require("../../config/supabase");
const { recordAuditLog } = require("../../services/audit.service");
const {
    getActivePaymentFeeSettings,
    normalizePaymentFeeSettings
} = require("../../services/platform-fee.service");
const AppError = require("../../utils/app-error");

async function getPlatformFeeSettings() {
    return getActivePaymentFeeSettings({ required: false });
}

async function savePlatformFeeSettings(payload, actor) {
    const now = new Date().toISOString();
    const currentSettings = await getActivePaymentFeeSettings({ required: false });

    const builder = currentSettings
        ? adminClient
            .from("payment_fee_settings")
            .update({
                platform_fee_percentage: payload.platform_fee_percentage,
                gateway_fee_percentage: payload.gateway_fee_percentage,
                gateway_flat_fee: payload.gateway_flat_fee,
                minimum_contribution_amount: payload.minimum_contribution_amount,
                is_active: true,
                updated_at: now
            })
            .eq("id", currentSettings.id)
        : adminClient
            .from("payment_fee_settings")
            .insert({
                platform_fee_percentage: payload.platform_fee_percentage,
                gateway_fee_percentage: payload.gateway_fee_percentage,
                gateway_flat_fee: payload.gateway_flat_fee,
                minimum_contribution_amount: payload.minimum_contribution_amount,
                is_active: true,
                updated_at: now
            });

    const { data, error } = await builder
        .select("*")
        .single();

    if (error || !data) {
        throw new AppError(500, "PAYMENT_FEE_SETTINGS_SAVE_FAILED", "Unable to save payment fee settings.", error);
    }

    const normalizedSettings = normalizePaymentFeeSettings(data);

    await recordAuditLog({
        userId: actor.id,
        action: "PAYMENT_FEE_SETTINGS_UPDATED",
        entity: "payment_fee_settings",
        entityId: normalizedSettings.id,
        metadata: {
            platform_fee_percentage: normalizedSettings.platform_fee_percentage,
            gateway_fee_percentage: normalizedSettings.gateway_fee_percentage,
            gateway_flat_fee: normalizedSettings.gateway_flat_fee,
            minimum_contribution_amount: normalizedSettings.minimum_contribution_amount
        }
    });

    return normalizedSettings;
}

module.exports = {
    getPlatformFeeSettings,
    savePlatformFeeSettings
};
