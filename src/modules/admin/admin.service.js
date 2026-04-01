const env = require("../../config/env");
const { adminClient } = require("../../config/supabase");
const { recordAuditLog } = require("../../services/audit.service");
const {
    getActivePaymentFeeSettings,
    normalizePaymentFeeSettings
} = require("../../services/platform-fee.service");
const AppError = require("../../utils/app-error");

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const GOVERNANCE_OVERVIEW_TTL_MS = 15 * 1000;

const governanceOverviewCache = {
    data: null,
    expiresAt: 0,
    inFlight: null
};

function toAmount(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : 0;
}

function getTimestamp(value) {
    const timestamp = Date.parse(String(value || ""));
    return Number.isFinite(timestamp) ? timestamp : null;
}

function isWithinWindow(value, startInclusive, endExclusive) {
    const timestamp = getTimestamp(value);

    if (timestamp === null) {
        return false;
    }

    return timestamp >= startInclusive.getTime() && timestamp < endExclusive.getTime();
}

function isOnOrAfter(value, startInclusive) {
    const timestamp = getTimestamp(value);

    if (timestamp === null) {
        return false;
    }

    return timestamp >= startInclusive.getTime();
}

function addDays(date, days) {
    return new Date(date.getTime() + (days * DAY_IN_MS));
}

function startOfUtcDay(date) {
    const next = new Date(date);
    next.setUTCHours(0, 0, 0, 0);
    return next;
}

function formatCurrency(value) {
    return new Intl.NumberFormat("en-TZ", {
        style: "currency",
        currency: "TZS",
        maximumFractionDigits: 0
    }).format(toAmount(value));
}

function formatSignedCount(value) {
    const normalized = Number(value || 0);

    if (normalized > 0) {
        return `+${normalized}`;
    }

    return String(normalized);
}

function formatDuration(seconds) {
    const safeSeconds = Math.max(0, Math.floor(Number(seconds || 0)));
    const days = Math.floor(safeSeconds / 86400);
    const hours = Math.floor((safeSeconds % 86400) / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);

    if (days > 0) {
        return `${days}d ${hours}h`;
    }

    if (hours > 0) {
        return `${hours}h ${minutes}m`;
    }

    if (minutes > 0) {
        return `${minutes}m`;
    }

    return `${safeSeconds}s`;
}

function buildDeltaTrend(current, previous, { comparisonLabel, higherIsBetter = true, neutralLabel = "No change" }) {
    const delta = Number(current || 0) - Number(previous || 0);

    if (delta === 0) {
        return {
            direction: "neutral",
            tone: "neutral",
            label: neutralLabel
        };
    }

    const improved = higherIsBetter ? delta > 0 : delta < 0;

    return {
        direction: delta > 0 ? "up" : "down",
        tone: improved ? "positive" : "negative",
        label: `${formatSignedCount(delta)} vs previous ${comparisonLabel}`
    };
}

function buildPercentTrend(current, previous, { comparisonLabel, higherIsBetter = true, neutralLabel = "No change" }) {
    const currentValue = Number(current || 0);
    const previousValue = Number(previous || 0);

    if (currentValue === 0 && previousValue === 0) {
        return {
            direction: "neutral",
            tone: "neutral",
            label: neutralLabel
        };
    }

    if (previousValue === 0) {
        return {
            direction: currentValue > 0 ? "up" : "neutral",
            tone: higherIsBetter ? "positive" : "negative",
            label: `New activity vs previous ${comparisonLabel}`
        };
    }

    const percent = ((currentValue - previousValue) / previousValue) * 100;

    if (percent === 0) {
        return {
            direction: "neutral",
            tone: "neutral",
            label: neutralLabel
        };
    }

    const improved = higherIsBetter ? percent > 0 : percent < 0;

    return {
        direction: percent > 0 ? "up" : "down",
        tone: improved ? "positive" : "negative",
        label: `${percent > 0 ? "+" : ""}${percent.toFixed(0)}% vs previous ${comparisonLabel}`
    };
}

function normalizeHealthStatus(status) {
    if (status === "critical") {
        return 2;
    }

    if (status === "warning") {
        return 1;
    }

    return 0;
}

function normalizeAlertSeverity(severity) {
    if (severity === "critical") {
        return 2;
    }

    if (severity === "warning") {
        return 1;
    }

    return 0;
}

function humanizeAction(action) {
    return String(action || "")
        .replace(/_/g, " ")
        .replace(/\b\w/g, (character) => character.toUpperCase());
}

function buildActivityFeedItem(log) {
    const metadata = log?.metadata && typeof log.metadata === "object" ? log.metadata : {};
    const action = String(log?.action || "").trim();

    if (action === "STAFF_ACCOUNT_CREATED") {
        return {
            id: log.id,
            title: "New staff account created",
            detail: `${humanizeAction(metadata.role || "staff")} account ${metadata.email ? `for ${metadata.email}` : "provisioned"}`
                .replace("Fund Manager", "Fund manager"),
            timestamp: log.timestamp,
            severity: "info"
        };
    }

    if (action === "EVENT_CREATED") {
        return {
            id: log.id,
            title: "Fund Manager created a contribution event",
            detail: `${Number(metadata.eligible_members || 0)} eligible members • expected total ${formatCurrency(metadata.expected_total || 0)}`,
            timestamp: log.timestamp,
            severity: "info"
        };
    }

    if (action === "CONTRIBUTION_PAYMENT_INITIATED") {
        return {
            id: log.id,
            title: "Contribution payment initiated",
            detail: `Gateway request started for ${formatCurrency(metadata.gross_amount || 0)}`,
            timestamp: log.timestamp,
            severity: "info"
        };
    }

    if (action === "CONTRIBUTION_PAYMENT_ORDER_POSTED") {
        return {
            id: log.id,
            title: "Payment gateway confirmed payment",
            detail: `${formatCurrency(metadata.posted_amount || 0)} posted into the contribution ledger`,
            timestamp: log.timestamp,
            severity: "success"
        };
    }

    if (action === "platform_fee_applied") {
        return {
            id: log.id,
            title: "Platform fee applied to a contribution payment",
            detail: `Fee ${formatCurrency(metadata.fee || 0)} on gross ${formatCurrency(metadata.gross_amount || 0)}`,
            timestamp: log.timestamp,
            severity: "info"
        };
    }

    if (action === "PAYMENT_FEE_SETTINGS_UPDATED") {
        return {
            id: log.id,
            title: "Payment fee settings updated",
            detail: `Platform ${Number(metadata.platform_fee_percentage || 0)}% • gateway ${Number(metadata.gateway_fee_percentage || 0)}% + ${formatCurrency(metadata.gateway_flat_fee || 0)}`,
            timestamp: log.timestamp,
            severity: "warning"
        };
    }

    if (action === "CONTRIBUTION_WAIVED") {
        return {
            id: log.id,
            title: "Contribution obligation waived",
            detail: `Ledger oversight recorded for contribution row ${log.entity_id || ""}`.trim(),
            timestamp: log.timestamp,
            severity: "warning"
        };
    }

    return {
        id: log.id,
        title: humanizeAction(action || log?.entity || "SYSTEM_ACTIVITY"),
        detail: log?.entity ? `Entity: ${String(log.entity).replace(/_/g, " ")}` : "Platform activity recorded.",
        timestamp: log?.timestamp || null,
        severity: "info"
    };
}

function buildTrendSeries(contributions, paymentOrders, now) {
    const today = startOfUtcDay(now);
    const firstDay = addDays(today, -29);
    const buckets = [];

    for (let index = 0; index < 30; index += 1) {
        const day = addDays(firstDay, index);
        const nextDay = addDays(day, 1);

        const totalContributions = contributions.filter((row) => isWithinWindow(row.paid_at, day, nextDay)).length;
        const totalPayments = paymentOrders.filter((row) => {
            const settledAt = row.posted_at || row.paid_at;
            const isSettled = row.status === "posted" || row.status === "paid" || toAmount(row.posted_amount) > 0;
            return isSettled && isWithinWindow(settledAt, day, nextDay);
        }).length;
        const failedPayments = paymentOrders.filter((row) => {
            const failedAt = row.failed_at || row.expired_at;
            const isFailed = row.status === "failed" || row.status === "expired";
            return isFailed && isWithinWindow(failedAt, day, nextDay);
        }).length;

        buckets.push({
            date: day.toISOString().slice(0, 10),
            total_contributions: totalContributions,
            total_payments: totalPayments,
            failed_payments: failedPayments
        });
    }

    return buckets;
}

function clearGovernanceOverviewCache() {
    governanceOverviewCache.data = null;
    governanceOverviewCache.expiresAt = 0;
    governanceOverviewCache.inFlight = null;
}

async function loadGovernanceOverview() {
    const now = new Date();
    const lastHour = new Date(now.getTime() - (60 * 60 * 1000));
    const last24Hours = new Date(now.getTime() - DAY_IN_MS);
    const last7Days = new Date(now.getTime() - (7 * DAY_IN_MS));
    const previous7Days = new Date(now.getTime() - (14 * DAY_IN_MS));
    const last30Days = new Date(now.getTime() - (30 * DAY_IN_MS));
    const previous30Days = new Date(now.getTime() - (60 * DAY_IN_MS));
    const todayStart = startOfUtcDay(now);
    const previous7DayAverageWindowStart = new Date(now.getTime() - (8 * DAY_IN_MS));

    const databaseProbeStartedAt = performance.now();
    const databaseProbePromise = adminClient
        .from("staff_profiles")
        .select("id")
        .limit(1)
        .then((result) => ({
            ...result,
            durationMs: Math.round(performance.now() - databaseProbeStartedAt)
        }));

    const [
        { error: databaseProbeError, durationMs: databaseLatencyMs = 0 },
        { data: staffProfiles, error: staffError },
        { data: members, error: membersError },
        { data: contributions, error: contributionsError },
        { data: paymentOrders, error: paymentOrdersError },
        { data: recentAuditLogs, error: recentAuditLogsError },
        { count: auditEntriesLast7Days, error: auditLast7Error },
        { count: auditEntriesPrevious7Days, error: auditPrevious7Error },
        { data: activeActorsLast7Days, error: activeActorsLast7Error },
        { count: refundRequestsLast30Days, error: refundLast30Error },
        { count: refundRequestsPrevious30Days, error: refundPrevious30Error },
        { count: refundRequestsToday, error: refundTodayError }
    ] = await Promise.all([
        databaseProbePromise,
        adminClient.from("staff_profiles").select("id, role, status, created_at"),
        adminClient.from("members").select("id, created_at"),
        adminClient.from("contributions").select("id, amount_paid, status, created_at, paid_at"),
        adminClient.from("contribution_payment_orders").select("id, status, gross_amount, posted_amount, platform_fee, created_at, initiated_at, paid_at, posted_at, failed_at, expired_at"),
        adminClient.from("audit_logs").select("id, action, entity, entity_id, metadata, timestamp").order("timestamp", { ascending: false }).limit(12),
        adminClient.from("audit_logs").select("*", { count: "exact", head: true }).gte("timestamp", last7Days.toISOString()),
        adminClient.from("audit_logs").select("*", { count: "exact", head: true }).gte("timestamp", previous7Days.toISOString()).lt("timestamp", last7Days.toISOString()),
        adminClient.from("audit_logs").select("user_id").gte("timestamp", last7Days.toISOString()).not("user_id", "is", null),
        adminClient.from("audit_logs").select("*", { count: "exact", head: true }).or("action.ilike.%refund%,entity.ilike.%refund%").gte("timestamp", last30Days.toISOString()),
        adminClient.from("audit_logs").select("*", { count: "exact", head: true }).or("action.ilike.%refund%,entity.ilike.%refund%").gte("timestamp", previous30Days.toISOString()).lt("timestamp", last30Days.toISOString()),
        adminClient.from("audit_logs").select("*", { count: "exact", head: true }).or("action.ilike.%refund%,entity.ilike.%refund%").gte("timestamp", todayStart.toISOString())
    ]);

    if (databaseProbeError || staffError || membersError || contributionsError || paymentOrdersError || recentAuditLogsError || auditLast7Error || auditPrevious7Error || activeActorsLast7Error || refundLast30Error || refundPrevious30Error || refundTodayError) {
        throw new AppError(500, "ADMIN_GOVERNANCE_OVERVIEW_FAILED", "Unable to load governance overview.", {
            databaseProbeError,
            staffError,
            membersError,
            contributionsError,
            paymentOrdersError,
            recentAuditLogsError,
            auditLast7Error,
            auditPrevious7Error,
            activeActorsLast7Error,
            refundLast30Error,
            refundPrevious30Error,
            refundTodayError
        });
    }

    const staffRows = staffProfiles || [];
    const memberRows = members || [];
    const contributionRows = contributions || [];
    const paymentOrderRows = paymentOrders || [];
    const auditRows = recentAuditLogs || [];

    const fundManagersCount = staffRows.filter((row) => row.role === "fund_manager").length;
    const activeStaffCount = staffRows.filter((row) => row.status === "active").length;
    const totalMembersCount = memberRows.length;
    const activeActorsCount = new Set((activeActorsLast7Days || []).map((row) => row.user_id)).size;
    const fundManagersAddedLast30Days = staffRows.filter((row) => row.role === "fund_manager" && isOnOrAfter(row.created_at, last30Days)).length;
    const membersAddedLast7Days = memberRows.filter((row) => isOnOrAfter(row.created_at, last7Days)).length;

    const totalContributionsCollected = contributionRows.reduce((sum, row) => sum + toAmount(row.amount_paid), 0);
    const totalContributionsLast30Days = contributionRows.reduce((sum, row) => (
        isOnOrAfter(row.paid_at, last30Days) ? sum + toAmount(row.amount_paid) : sum
    ), 0);
    const totalContributionsPrevious30Days = contributionRows.reduce((sum, row) => (
        isWithinWindow(row.paid_at, previous30Days, last30Days) ? sum + toAmount(row.amount_paid) : sum
    ), 0);

    const pendingPaymentOrdersCount = paymentOrderRows.filter((row) => row.status === "pending").length;
    const failedPaymentAttemptsLast30Days = paymentOrderRows.filter((row) => (
        (row.status === "failed" || row.status === "expired")
        && isOnOrAfter(row.failed_at || row.expired_at || row.created_at, last30Days)
    )).length;
    const failedPaymentAttemptsPrevious30Days = paymentOrderRows.filter((row) => (
        (row.status === "failed" || row.status === "expired")
        && isWithinWindow(row.failed_at || row.expired_at || row.created_at, previous30Days, last30Days)
    )).length;

    const platformRevenueEarned = paymentOrderRows.reduce((sum, row) => {
        const isSettled = row.status === "posted" || toAmount(row.posted_amount) > 0;
        return isSettled ? sum + toAmount(row.platform_fee) : sum;
    }, 0);
    const platformRevenueLast30Days = paymentOrderRows.reduce((sum, row) => {
        const settledAt = row.posted_at || row.paid_at;
        const isSettled = row.status === "posted" || toAmount(row.posted_amount) > 0;
        return isSettled && isOnOrAfter(settledAt, last30Days) ? sum + toAmount(row.platform_fee) : sum;
    }, 0);
    const platformRevenuePrevious30Days = paymentOrderRows.reduce((sum, row) => {
        const settledAt = row.posted_at || row.paid_at;
        const isSettled = row.status === "posted" || toAmount(row.posted_amount) > 0;
        return isSettled && isWithinWindow(settledAt, previous30Days, last30Days) ? sum + toAmount(row.platform_fee) : sum;
    }, 0);

    const failedPaymentsLastHour = paymentOrderRows.filter((row) => (
        (row.status === "failed" || row.status === "expired")
        && isOnOrAfter(row.failed_at || row.expired_at || row.created_at, lastHour)
    )).length;
    const failedPaymentsLast24Hours = paymentOrderRows.filter((row) => (
        (row.status === "failed" || row.status === "expired")
        && isOnOrAfter(row.failed_at || row.expired_at || row.created_at, last24Hours)
    )).length;
    const paymentAttemptsLast24Hours = paymentOrderRows.filter((row) => isOnOrAfter(row.initiated_at || row.created_at, last24Hours)).length;
    const paymentFailureRateLast24Hours = paymentAttemptsLast24Hours
        ? failedPaymentsLast24Hours / paymentAttemptsLast24Hours
        : 0;

    const todayContributionCount = contributionRows.filter((row) => isOnOrAfter(row.paid_at, todayStart)).length;
    const previous7DayContributionCount = contributionRows.filter((row) => isWithinWindow(row.paid_at, previous7DayAverageWindowStart, todayStart)).length;
    const averageContributionVolume = previous7DayContributionCount / 7;
    const unusualContributionSpike = todayContributionCount >= 5 && todayContributionCount > (averageContributionVolume * 2);

    const paymentGatewayStatus = !env.snippeEnabled || !env.snippeApiKey
        ? {
            status: "warning",
            value: "Configured offline",
            detail: "Snippe payments are disabled or missing an API key in this environment."
        }
        : paymentFailureRateLast24Hours >= 0.4 && failedPaymentsLast24Hours >= 3
            ? {
                status: "critical",
                value: "Degraded",
                detail: `${failedPaymentsLast24Hours} failed payment attempts were recorded in the last 24 hours.`
            }
            : failedPaymentsLast24Hours > 0
                ? {
                    status: "warning",
                    value: "Monitor",
                    detail: `${failedPaymentsLast24Hours} failed payment attempts were recorded in the last 24 hours.`
                }
                : {
                    status: "healthy",
                    value: "Online",
                    detail: "Snippe payment processing is configured and responding within normal thresholds."
                };

    const databaseHealthStatus = databaseLatencyMs >= 400
        ? "critical"
        : databaseLatencyMs >= 180
            ? "warning"
            : "healthy";

    const systemHealth = [
        {
            key: "api",
            label: "API Status",
            value: "Online",
            status: "healthy",
            detail: "Fund-Me API is responding and serving governance requests."
        },
        {
            key: "payments",
            label: "Payment Gateway Status",
            value: paymentGatewayStatus.value,
            status: paymentGatewayStatus.status,
            detail: paymentGatewayStatus.detail
        },
        {
            key: "database",
            label: "Database Latency",
            value: `${databaseLatencyMs}ms`,
            status: databaseHealthStatus,
            detail: "Supabase probe latency measured with a lightweight round-trip during the current governance refresh."
        },
        {
            key: "queue",
            label: "Queue / Job Workers",
            value: "Inline processing",
            status: "healthy",
            detail: "No background queue is configured; platform jobs execute inline in the request flow."
        },
        {
            key: "uptime",
            label: "System Uptime",
            value: formatDuration(process.uptime()),
            status: "healthy",
            detail: "Time since the API service last restarted."
        }
    ];

    const systemAlerts = [];

    if (failedPaymentsLastHour > 0) {
        systemAlerts.push({
            id: "failed-payments-hour",
            severity: failedPaymentsLastHour >= 4 ? "critical" : "warning",
            title: `${failedPaymentsLastHour} failed payments in the last hour`,
            detail: "Recent gateway declines or expiries require finance and technical review.",
            timestamp: now.toISOString()
        });
    }

    if (paymentGatewayStatus.status === "critical") {
        systemAlerts.push({
            id: "gateway-degraded",
            severity: "critical",
            title: "Payment gateway outage risk detected",
            detail: paymentGatewayStatus.detail,
            timestamp: now.toISOString()
        });
    } else if (paymentGatewayStatus.status === "warning") {
        systemAlerts.push({
            id: "gateway-warning",
            severity: "warning",
            title: "Payment gateway needs attention",
            detail: paymentGatewayStatus.detail,
            timestamp: now.toISOString()
        });
    }

    if (databaseHealthStatus !== "healthy") {
        systemAlerts.push({
            id: "database-latency",
            severity: databaseHealthStatus === "critical" ? "critical" : "warning",
            title: "Database latency is elevated",
            detail: `Current governance query latency is ${databaseLatencyMs}ms.`,
            timestamp: now.toISOString()
        });
    }

    if (unusualContributionSpike) {
        systemAlerts.push({
            id: "contribution-spike",
            severity: "info",
            title: "Unusual contribution spike detected",
            detail: `${todayContributionCount} contribution settlements were recorded today, above the trailing 7-day average.`,
            timestamp: now.toISOString()
        });
    }

    if ((refundRequestsToday || 0) > 0) {
        systemAlerts.push({
            id: "refund-requests",
            severity: (refundRequestsToday || 0) >= 3 ? "critical" : "warning",
            title: `${refundRequestsToday} refund request(s) logged today`,
            detail: "Refund activity should be reviewed by governance and finance oversight.",
            timestamp: now.toISOString()
        });
    }

    if (!systemAlerts.length) {
        systemAlerts.push({
            id: "no-active-alerts",
            severity: "info",
            title: "No active governance alerts",
            detail: "Payment, audit, and platform signals are currently within expected operating thresholds.",
            timestamp: now.toISOString()
        });
    }

    const maxHealthSeverity = systemHealth.reduce((max, item) => Math.max(max, normalizeHealthStatus(item.status)), 0);
    const maxAlertSeverity = systemAlerts.reduce((max, item) => Math.max(max, normalizeAlertSeverity(item.severity)), 0);
    const overallStatus = Math.max(maxHealthSeverity, maxAlertSeverity) >= 2
        ? "critical"
        : Math.max(maxHealthSeverity, maxAlertSeverity) === 1
            ? "degraded"
            : "healthy";

    return {
        generated_at: now.toISOString(),
        overall_status: overallStatus,
        platform_kpis: {
            fund_managers: {
                value: fundManagersCount,
                trend: fundManagersAddedLast30Days > 0
                    ? { direction: "up", tone: "positive", label: `+${fundManagersAddedLast30Days} added in 30d` }
                    : { direction: "neutral", tone: "neutral", label: "No new managers in 30d" }
            },
            active_staff: {
                value: activeStaffCount,
                trend: staffRows.length
                    ? { direction: "neutral", tone: "neutral", label: `${Math.round((activeStaffCount / staffRows.length) * 100)}% of staff enabled` }
                    : { direction: "neutral", tone: "neutral", label: "No staff provisioned" }
            },
            total_members: {
                value: totalMembersCount,
                trend: membersAddedLast7Days > 0
                    ? { direction: "up", tone: "positive", label: `+${membersAddedLast7Days} joined in 7d` }
                    : { direction: "neutral", tone: "neutral", label: "No new members in 7d" }
            },
            audit_entries_7d: {
                value: auditEntriesLast7Days || 0,
                trend: buildDeltaTrend(auditEntriesLast7Days || 0, auditEntriesPrevious7Days || 0, {
                    comparisonLabel: "7d",
                    higherIsBetter: true,
                    neutralLabel: "Same activity as previous 7d"
                })
            },
            active_actors_7d: {
                value: activeActorsCount,
                trend: {
                    direction: "neutral",
                    tone: "neutral",
                    label: "Distinct users captured in the audit trail"
                }
            }
        },
        financial_integrity: {
            total_contributions: {
                value: totalContributionsCollected,
                trend: buildPercentTrend(totalContributionsLast30Days, totalContributionsPrevious30Days, {
                    comparisonLabel: "30d",
                    higherIsBetter: true,
                    neutralLabel: "Same volume as previous 30d"
                })
            },
            pending_payments: {
                value: pendingPaymentOrdersCount,
                trend: pendingPaymentOrdersCount > 0
                    ? { direction: "neutral", tone: "negative", label: `${pendingPaymentOrdersCount} payment session(s) still open` }
                    : { direction: "neutral", tone: "positive", label: "No open payment sessions" }
            },
            failed_payments: {
                value: failedPaymentAttemptsLast30Days,
                trend: buildDeltaTrend(failedPaymentAttemptsLast30Days, failedPaymentAttemptsPrevious30Days, {
                    comparisonLabel: "30d",
                    higherIsBetter: false,
                    neutralLabel: "Same failure volume as previous 30d"
                })
            },
            refund_requests: {
                value: refundRequestsLast30Days || 0,
                trend: (refundRequestsLast30Days || 0) > 0 || (refundRequestsPrevious30Days || 0) > 0
                    ? buildDeltaTrend(refundRequestsLast30Days || 0, refundRequestsPrevious30Days || 0, {
                        comparisonLabel: "30d",
                        higherIsBetter: false,
                        neutralLabel: "No change in refund demand"
                    })
                    : { direction: "neutral", tone: "positive", label: "No refund requests logged" }
            },
            platform_revenue: {
                value: platformRevenueEarned,
                trend: buildPercentTrend(platformRevenueLast30Days, platformRevenuePrevious30Days, {
                    comparisonLabel: "30d",
                    higherIsBetter: true,
                    neutralLabel: "Same revenue as previous 30d"
                })
            }
        },
        system_health: systemHealth,
        system_alerts: systemAlerts,
        activity_feed: auditRows.map(buildActivityFeedItem),
        contribution_trend: buildTrendSeries(contributionRows, paymentOrderRows, now)
    };
}

async function getGovernanceOverview() {
    if (governanceOverviewCache.data && governanceOverviewCache.expiresAt > Date.now()) {
        return governanceOverviewCache.data;
    }

    if (governanceOverviewCache.inFlight) {
        return governanceOverviewCache.inFlight;
    }

    governanceOverviewCache.inFlight = loadGovernanceOverview()
        .then((overview) => {
            governanceOverviewCache.data = overview;
            governanceOverviewCache.expiresAt = Date.now() + GOVERNANCE_OVERVIEW_TTL_MS;
            return overview;
        })
        .catch((error) => {
            clearGovernanceOverviewCache();
            throw error;
        })
        .finally(() => {
            governanceOverviewCache.inFlight = null;
        });

    return governanceOverviewCache.inFlight;
}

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

    clearGovernanceOverviewCache();

    return normalizedSettings;
}

module.exports = {
    getGovernanceOverview,
    getPlatformFeeSettings,
    savePlatformFeeSettings
};
