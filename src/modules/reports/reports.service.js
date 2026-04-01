const { adminClient } = require("../../config/supabase");
const AppError = require("../../utils/app-error");
const { generateReportPdfBuffer } = require("./report-pdf.service");

function applyDateFilters(builder, query, column) {
    let nextBuilder = builder;

    if (query.date_from) {
        nextBuilder = nextBuilder.gte(column, `${query.date_from}T00:00:00.000Z`);
    }

    if (query.date_to) {
        nextBuilder = nextBuilder.lte(column, `${query.date_to}T23:59:59.999Z`);
    }

    return nextBuilder;
}

function matchesDateRange(value, query) {
    if (!value) {
        return !query.date_from && !query.date_to;
    }

    const timestamp = new Date(value).getTime();
    if (Number.isNaN(timestamp)) {
        return false;
    }

    if (query.date_from) {
        const from = new Date(`${query.date_from}T00:00:00.000Z`).getTime();
        if (timestamp < from) {
            return false;
        }
    }

    if (query.date_to) {
        const to = new Date(`${query.date_to}T23:59:59.999Z`).getTime();
        if (timestamp > to) {
            return false;
        }
    }

    return true;
}

function normalizeSearchTerm(value) {
    return String(value || "").trim().toLowerCase();
}

function matchesSearch(query, values) {
    const searchTerm = normalizeSearchTerm(query.search);
    if (!searchTerm) {
        return true;
    }

    return values.some((value) => String(value || "").toLowerCase().includes(searchTerm));
}

function formatCurrency(value) {
    return new Intl.NumberFormat("en-TZ", {
        style: "currency",
        currency: "TZS",
        maximumFractionDigits: 0
    }).format(Number(value || 0));
}

function formatDateTime(value) {
    if (!value) {
        return "N/A";
    }

    return new Intl.DateTimeFormat("en-TZ", {
        dateStyle: "medium",
        timeStyle: "short"
    }).format(new Date(value));
}

function formatDate(value) {
    if (!value) {
        return "N/A";
    }

    return new Intl.DateTimeFormat("en-TZ", {
        dateStyle: "medium"
    }).format(new Date(value));
}

function getEventTypeLabel(value) {
    if (value === "medical_emergency") {
        return "Medical Emergency";
    }

    return String(value || "")
        .split("_")
        .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
        .join(" ");
}

async function fetchContributionReportRows() {
    const selectWithTargetAmount = "id, event_id, member_id, expected_amount, amount_paid, status, payment_method, payment_reference, created_at, paid_at, events(id, title, event_type, deadline, status, target_amount), members(id, full_name, department)";
    const selectWithoutTargetAmount = "id, event_id, member_id, expected_amount, amount_paid, status, payment_method, payment_reference, created_at, paid_at, events(id, title, event_type, deadline, status), members(id, full_name, department)";

    let { data, error } = await adminClient
        .from("contributions")
        .select(selectWithTargetAmount)
        .order("created_at", { ascending: false });

    if (error?.code === "42703" && String(error.message || "").includes("target_amount")) {
        ({ data, error } = await adminClient
            .from("contributions")
            .select(selectWithoutTargetAmount)
            .order("created_at", { ascending: false }));

        if (!error) {
            data = (data || []).map((row) => ({
                ...row,
                events: row.events
                    ? {
                        ...row.events,
                        target_amount: null
                    }
                    : row.events
            }));
        }
    }

    if (error) {
        throw new AppError(500, "REPORT_ROWS_FETCH_FAILED", "Unable to load contribution report rows.", error);
    }

    return data || [];
}

async function getDashboardSummary() {
    const [
        { data: events, error: eventsError },
        { data: contributions, error: contributionsError },
        { data: members, error: membersError },
        { data: paymentOrders, error: paymentOrdersError }
    ] = await Promise.all([
        adminClient.from("events").select("id, status"),
        adminClient.from("contributions").select("id, expected_amount, amount_paid, status"),
        adminClient.from("member_contribution_summary").select("member_id, participation_rate"),
        adminClient.from("contribution_payment_orders").select("status, platform_fee, posted_amount")
    ]);

    if (eventsError || contributionsError || membersError || paymentOrdersError) {
        throw new AppError(500, "DASHBOARD_SUMMARY_FAILED", "Unable to load dashboard summary.", {
            eventsError,
            contributionsError,
            membersError,
            paymentOrdersError
        });
    }

    const activeEvents = (events || []).filter((row) => row.status === "active" || row.status === "collection").length;
    const totalCollected = (contributions || []).reduce((sum, row) => sum + Number(row.amount_paid || 0), 0);
    const pendingContributions = (contributions || []).reduce((sum, row) => {
        if (row.status === "pending" || row.status === "partial") {
            return sum + Math.max(Number(row.expected_amount || 0) - Number(row.amount_paid || 0), 0);
        }
        return sum;
    }, 0);
    const participationRate = (members || []).length
        ? (members || []).reduce((sum, row) => sum + Number(row.participation_rate || 0), 0) / members.length
        : 0;
    const platformRevenueAccrued = (paymentOrders || []).reduce((sum, row) => {
        const postedAmount = Number(row.posted_amount || 0);
        const isSettled = row.status === "posted" || postedAmount > 0;

        if (!isSettled) {
            return sum;
        }

        return sum + Number(row.platform_fee || 0);
    }, 0);

    return {
        active_events: activeEvents,
        total_collected: totalCollected,
        pending_contributions: pendingContributions,
        participation_rate: Number(participationRate.toFixed(4)),
        platform_revenue_accrued: Number(platformRevenueAccrued.toFixed(2))
    };
}

async function getEventSummary(query) {
    const rows = await fetchContributionReportRows();
    const grouped = new Map();

    for (const row of rows) {
        const event = row.events;
        const member = row.members;

        if (!event) {
            continue;
        }

        if (query.event_type && event.event_type !== query.event_type) {
            continue;
        }

        if (query.department && member?.department !== query.department) {
            continue;
        }

        if (query.status && row.status !== query.status) {
            continue;
        }

        if (!matchesDateRange(event.deadline, query)) {
            continue;
        }

        if (!matchesSearch(query, [event.title, event.event_type, event.status, member?.department])) {
            continue;
        }

        const current = grouped.get(event.id) || {
            event_id: event.id,
            title: event.title,
            event_type: event.event_type,
            status: event.status,
            deadline: event.deadline,
            target_amount: event.target_amount,
            expected_total: 0,
            collected_total: 0,
            pending_total: 0,
            paid_members: 0,
            pending_members: 0
        };

        const expectedAmount = Number(row.expected_amount || 0);
        const amountPaid = Number(row.amount_paid || 0);
        current.expected_total += expectedAmount;
        current.collected_total += amountPaid;
        current.pending_total += Math.max(expectedAmount - amountPaid, 0);

        if (row.status === "paid") {
            current.paid_members += 1;
        }

        if (row.status === "pending" || row.status === "partial") {
            current.pending_members += 1;
        }

        grouped.set(event.id, current);
    }

    return Array.from(grouped.values()).sort((left, right) => new Date(right.deadline).getTime() - new Date(left.deadline).getTime());
}

async function getMemberHistory(query) {
    const rows = await fetchContributionReportRows();

    return rows.filter((row) => {
        if (query.member_id && row.member_id !== query.member_id) {
            return false;
        }

        if (query.status && row.status !== query.status) {
            return false;
        }

        if (query.department && row.members?.department !== query.department) {
            return false;
        }

        if (query.event_type && row.events?.event_type !== query.event_type) {
            return false;
        }

        if (!matchesDateRange(row.created_at, query)) {
            return false;
        }

        return matchesSearch(query, [
            row.members?.full_name,
            row.members?.department,
            row.events?.title,
            row.events?.event_type,
            row.payment_reference,
            row.status
        ]);
    });
}

async function getOutstandingContributions(query) {
    const rows = await fetchContributionReportRows();

    return rows.filter((row) => {
        if (!(row.status === "pending" || row.status === "partial")) {
            return false;
        }

        if (query.department && row.members?.department !== query.department) {
            return false;
        }

        if (query.member_id && row.member_id !== query.member_id) {
            return false;
        }

        if (query.event_type && row.events?.event_type !== query.event_type) {
            return false;
        }

        if (query.status && row.status !== query.status) {
            return false;
        }

        if (!matchesDateRange(row.events?.deadline || row.created_at, query)) {
            return false;
        }

        return matchesSearch(query, [
            row.members?.full_name,
            row.members?.department,
            row.events?.title,
            row.events?.event_type,
            row.status
        ]);
    });
}

async function getDepartmentParticipation(query) {
    const rows = await fetchContributionReportRows();
    const grouped = new Map();

    for (const row of rows) {
        const department = row.members?.department;

        if (!department) {
            continue;
        }

        if (query.department && department !== query.department) {
            continue;
        }

        if (query.event_type && row.events?.event_type !== query.event_type) {
            continue;
        }

        if (query.member_id && row.member_id !== query.member_id) {
            continue;
        }

        if (query.status && row.status !== query.status) {
            continue;
        }

        if (!matchesDateRange(row.paid_at || row.created_at, query)) {
            continue;
        }

        if (!matchesSearch(query, [department, row.events?.title, row.events?.event_type])) {
            continue;
        }

        const current = grouped.get(department) || {
            department,
            events_participated: new Set(),
            total_contributed: 0
        };

        current.events_participated.add(row.event_id);
        current.total_contributed += Number(row.amount_paid || 0);
        grouped.set(department, current);
    }

    return Array.from(grouped.values())
        .map((row) => ({
            department: row.department,
            events_participated: row.events_participated.size,
            total_contributed: row.total_contributed
        }))
        .sort((left, right) => right.total_contributed - left.total_contributed);
}

async function getYearlyContributionSummary(query) {
    let builder = adminClient
        .from("contributions")
        .select("member_id, status, paid_at, amount_paid, payment_reference, events(title, event_type), members(full_name, department)")
        .not("paid_at", "is", null)
        .order("paid_at", { ascending: false });

    builder = applyDateFilters(builder, query, "paid_at");

    const { data, error } = await builder;

    if (error) {
        throw new AppError(500, "YEARLY_SUMMARY_FAILED", "Unable to load yearly contribution summary.", error);
    }

    const grouped = new Map();

    for (const row of data || []) {
        if (query.member_id && row.member_id !== query.member_id) {
            continue;
        }

        if (query.status && row.status !== query.status) {
            continue;
        }

        if (query.event_type && row.events?.event_type !== query.event_type) {
            continue;
        }

        if (query.department && row.members?.department !== query.department) {
            continue;
        }

        if (!matchesSearch(query, [row.events?.title, row.events?.event_type, row.members?.full_name, row.members?.department, row.payment_reference])) {
            continue;
        }

        const date = new Date(row.paid_at);
        const year = String(date.getUTCFullYear());
        const current = grouped.get(year) || { year, total_contributed: 0, payments_recorded: 0 };
        current.total_contributed += Number(row.amount_paid || 0);
        current.payments_recorded += 1;
        grouped.set(year, current);
    }

    return Array.from(grouped.values()).sort((left, right) => Number(right.year) - Number(left.year));
}

function buildFilterBadges(query) {
    return [
        query.search ? `Search: ${query.search}` : null,
        query.event_type ? `Event type: ${getEventTypeLabel(query.event_type)}` : null,
        query.department ? `Department: ${query.department}` : null,
        query.status ? `Payment status: ${query.status}` : null,
        query.date_from ? `Date from: ${formatDate(query.date_from)}` : null,
        query.date_to ? `Date to: ${formatDate(query.date_to)}` : null
    ].filter(Boolean);
}

async function buildReportExportPayload(query) {
    const generatedAt = formatDateTime(new Date().toISOString());
    const filters = buildFilterBadges(query);

    if (query.report === "events") {
        const rows = await getEventSummary(query);
        const totalCollected = rows.reduce((sum, row) => sum + Number(row.collected_total || 0), 0);
        const totalPending = rows.reduce((sum, row) => sum + Number(row.pending_total || 0), 0);
        const totalProjected = rows.reduce((sum, row) => sum + Number(row.expected_total || 0), 0);

        return {
            title: "Event Summary Report",
            subtitle: "Track support targets, projected obligations, collection progress, and unresolved balances by contribution event.",
            generatedAt,
            rowCountLabel: `${rows.length} event row(s)`,
            filters,
            tableTitle: "Event performance",
            landscape: true,
            metrics: [
                { label: "Events", value: String(rows.length), helper: "Visible contribution events under the current filters." },
                { label: "Projected total", value: formatCurrency(totalProjected), helper: "Total expected obligation across visible events." },
                { label: "Collected total", value: formatCurrency(totalCollected), helper: "Amounts already posted into the contribution ledger." },
                { label: "Pending total", value: formatCurrency(totalPending), helper: "Open balance still outstanding across visible events." }
            ],
            columns: [
                { key: "title", header: "Event" },
                { key: "event_type", header: "Type" },
                { key: "deadline", header: "Deadline" },
                { key: "target_amount", header: "Target" },
                { key: "expected_total", header: "Projected" },
                { key: "collected_total", header: "Collected" },
                { key: "pending_total", header: "Pending" },
                { key: "status", header: "Status" }
            ],
            rows: rows.map((row) => ({
                title: row.title,
                event_type: getEventTypeLabel(row.event_type),
                deadline: formatDate(row.deadline),
                target_amount: row.target_amount ? formatCurrency(row.target_amount) : "Not set",
                expected_total: formatCurrency(row.expected_total),
                collected_total: formatCurrency(row.collected_total),
                pending_total: formatCurrency(row.pending_total),
                status: row.status
            })),
            filename: `fund-me-event-summary-${new Date().toISOString().slice(0, 10)}.pdf`
        };
    }

    if (query.report === "outstanding") {
        const rows = await getOutstandingContributions(query);
        const outstandingTotal = rows.reduce((sum, row) => sum + Math.max(Number(row.expected_amount || 0) - Number(row.amount_paid || 0), 0), 0);

        return {
            title: "Outstanding Contributions Report",
            subtitle: "Use this report to follow up pending and partially paid obligations before the collection window closes.",
            generatedAt,
            rowCountLabel: `${rows.length} outstanding row(s)`,
            filters,
            tableTitle: "Outstanding ledger rows",
            landscape: true,
            metrics: [
                { label: "Open rows", value: String(rows.length), helper: "Pending and partial rows still awaiting settlement." },
                { label: "Expected total", value: formatCurrency(rows.reduce((sum, row) => sum + Number(row.expected_amount || 0), 0)), helper: "Total obligation originally assigned to these rows." },
                { label: "Collected so far", value: formatCurrency(rows.reduce((sum, row) => sum + Number(row.amount_paid || 0), 0)), helper: "Amounts already posted into the outstanding row set." },
                { label: "Outstanding total", value: formatCurrency(outstandingTotal), helper: "Balance still open across the filtered ledger rows." }
            ],
            columns: [
                { key: "member", header: "Member" },
                { key: "department", header: "Department" },
                { key: "event", header: "Event" },
                { key: "event_type", header: "Type" },
                { key: "deadline", header: "Deadline" },
                { key: "expected", header: "Expected" },
                { key: "paid", header: "Paid" },
                { key: "outstanding", header: "Outstanding" },
                { key: "status", header: "Status" }
            ],
            rows: rows.map((row) => ({
                member: row.members?.full_name || "Member",
                department: row.members?.department || "Unassigned",
                event: row.events?.title || "Event",
                event_type: row.events?.event_type ? getEventTypeLabel(row.events.event_type) : "N/A",
                deadline: formatDate(row.events?.deadline || null),
                expected: formatCurrency(row.expected_amount),
                paid: formatCurrency(row.amount_paid),
                outstanding: formatCurrency(Math.max(Number(row.expected_amount || 0) - Number(row.amount_paid || 0), 0)),
                status: row.status
            })),
            filename: `fund-me-outstanding-${new Date().toISOString().slice(0, 10)}.pdf`
        };
    }

    if (query.report === "members") {
        const rows = await getMemberHistory(query);

        return {
            title: "Member Contribution History",
            subtitle: "Trace payment history across members, events, methods, and posting references for finance and audit review.",
            generatedAt,
            rowCountLabel: `${rows.length} member ledger row(s)`,
            filters,
            tableTitle: "Member payment trace",
            landscape: true,
            metrics: [
                { label: "Ledger rows", value: String(rows.length), helper: "Contribution rows visible under the current filters." },
                { label: "Expected amount", value: formatCurrency(rows.reduce((sum, row) => sum + Number(row.expected_amount || 0), 0)), helper: "Total obligation across the visible member history rows." },
                { label: "Paid amount", value: formatCurrency(rows.reduce((sum, row) => sum + Number(row.amount_paid || 0), 0)), helper: "Posted payments currently visible in this report." },
                { label: "Paid rows", value: String(rows.filter((row) => row.status === "paid").length), helper: "Rows that are fully settled and posted." }
            ],
            columns: [
                { key: "member", header: "Member" },
                { key: "department", header: "Department" },
                { key: "event", header: "Event" },
                { key: "event_type", header: "Type" },
                { key: "expected", header: "Expected" },
                { key: "paid", header: "Paid" },
                { key: "status", header: "Status" },
                { key: "method", header: "Payment Method" },
                { key: "reference", header: "Reference" },
                { key: "paid_at", header: "Paid At" }
            ],
            rows: rows.map((row) => ({
                member: row.members?.full_name || "Member",
                department: row.members?.department || "Unassigned",
                event: row.events?.title || "Event",
                event_type: row.events?.event_type ? getEventTypeLabel(row.events.event_type) : "N/A",
                expected: formatCurrency(row.expected_amount),
                paid: formatCurrency(row.amount_paid),
                status: row.status,
                method: row.payment_method || "N/A",
                reference: row.payment_reference || "N/A",
                paid_at: formatDateTime(row.paid_at || null)
            })),
            filename: `fund-me-member-history-${new Date().toISOString().slice(0, 10)}.pdf`
        };
    }

    if (query.report === "departments") {
        const rows = await getDepartmentParticipation(query);

        return {
            title: "Department Participation Report",
            subtitle: "Compare how departments are participating in contribution drives and how much has already been posted from each department.",
            generatedAt,
            rowCountLabel: `${rows.length} department row(s)`,
            filters,
            tableTitle: "Department contribution performance",
            landscape: false,
            metrics: [
                { label: "Departments", value: String(rows.length), helper: "Departments represented under the current report filters." },
                { label: "Events covered", value: String(rows.reduce((sum, row) => sum + Number(row.events_participated || 0), 0)), helper: "Sum of event participation counts across visible departments." },
                { label: "Total contributed", value: formatCurrency(rows.reduce((sum, row) => sum + Number(row.total_contributed || 0), 0)), helper: "Posted contribution volume across visible departments." },
                { label: "Top performer", value: rows[0]?.department || "N/A", helper: "Department contributing the highest visible amount." }
            ],
            columns: [
                { key: "department", header: "Department" },
                { key: "events_participated", header: "Events Participated" },
                { key: "total_contributed", header: "Total Contributed" }
            ],
            rows: rows.map((row) => ({
                department: row.department,
                events_participated: String(row.events_participated),
                total_contributed: formatCurrency(row.total_contributed)
            })),
            filename: `fund-me-department-participation-${new Date().toISOString().slice(0, 10)}.pdf`
        };
    }

    const rows = await getYearlyContributionSummary(query);

    return {
        title: "Yearly Contribution Summary",
        subtitle: "Track posted contribution volume and payment activity by calendar year for operational planning and annual review.",
        generatedAt,
        rowCountLabel: `${rows.length} yearly bucket(s)`,
        filters,
        tableTitle: "Yearly contribution summary",
        landscape: false,
        metrics: [
            { label: "Years covered", value: String(rows.length), helper: "Distinct yearly buckets visible under the current filters." },
            { label: "Total contributed", value: formatCurrency(rows.reduce((sum, row) => sum + Number(row.total_contributed || 0), 0)), helper: "Posted contribution amount across the visible years." },
            { label: "Payments recorded", value: String(rows.reduce((sum, row) => sum + Number(row.payments_recorded || 0), 0)), helper: "Total payment postings visible in the current yearly summary." },
            { label: "Latest year", value: rows[0]?.year || "N/A", helper: "Most recent year represented in this report set." }
        ],
        columns: [
            { key: "year", header: "Year" },
            { key: "total_contributed", header: "Total Contributed" },
            { key: "payments_recorded", header: "Payments Recorded" }
        ],
        rows: rows.map((row) => ({
            year: row.year,
            total_contributed: formatCurrency(row.total_contributed),
            payments_recorded: String(row.payments_recorded)
        })),
        filename: `fund-me-yearly-summary-${new Date().toISOString().slice(0, 10)}.pdf`
    };
}

async function exportReportPdf(query) {
    const payload = await buildReportExportPayload(query);
    const buffer = await generateReportPdfBuffer(payload);

    return {
        filename: payload.filename,
        buffer
    };
}

module.exports = {
    getDashboardSummary,
    getEventSummary,
    getMemberHistory,
    getOutstandingContributions,
    getDepartmentParticipation,
    getYearlyContributionSummary,
    exportReportPdf
};
