const puppeteer = require("puppeteer");

const env = require("../../config/env");

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function renderFilterChips(filters) {
    if (!filters.length) {
        return `<span class="empty-chip">No filters applied</span>`;
    }

    return filters.map((filter) => `<span class="chip">${escapeHtml(filter)}</span>`).join("");
}

function renderMetricCards(metrics) {
    return metrics.map((metric) => `
        <div class="metric-card">
            <div class="metric-label">${escapeHtml(metric.label)}</div>
            <div class="metric-value">${escapeHtml(metric.value)}</div>
            <div class="metric-helper">${escapeHtml(metric.helper)}</div>
        </div>
    `).join("");
}

function renderTable(columns, rows) {
    const header = columns.map((column) => `<th>${escapeHtml(column.header)}</th>`).join("");

    const body = rows.length
        ? rows.map((row) => `
            <tr>
                ${columns.map((column) => `<td>${escapeHtml(row[column.key] ?? "")}</td>`).join("")}
            </tr>
        `).join("")
        : `<tr><td colspan="${columns.length}" class="empty-state">No rows matched the selected report filters.</td></tr>`;

    return `
        <table>
            <thead>
                <tr>${header}</tr>
            </thead>
            <tbody>
                ${body}
            </tbody>
        </table>
    `;
}

function buildReportHtml(payload) {
    return `
        <!DOCTYPE html>
        <html lang="en">
            <head>
                <meta charset="UTF-8" />
                <title>${escapeHtml(payload.title)}</title>
                <style>
                    :root {
                        color-scheme: light;
                        --primary-900: #0A0573;
                        --primary-700: #1A0FA3;
                        --accent-500: #1FA8E6;
                        --success: #16A34A;
                        --warning: #F59E0B;
                        --border: #D9E2F1;
                        --text-primary: #0F172A;
                        --text-secondary: #475569;
                        --surface: #FFFFFF;
                        --surface-alt: #F8FAFC;
                    }

                    * {
                        box-sizing: border-box;
                    }

                    body {
                        margin: 0;
                        font-family: Inter, "Segoe UI", Arial, sans-serif;
                        color: var(--text-primary);
                        background: #F4F7FB;
                    }

                    .page {
                        padding: 18mm 14mm 16mm;
                    }

                    .hero {
                        padding: 16px 18px;
                        border-radius: 18px;
                        color: #FFFFFF;
                        background: linear-gradient(135deg, var(--primary-900), var(--accent-500));
                        border: 1px solid rgba(255, 255, 255, 0.16);
                    }

                    .eyebrow {
                        margin: 0 0 8px;
                        font-size: 11px;
                        letter-spacing: 0.22em;
                        text-transform: uppercase;
                        opacity: 0.78;
                    }

                    .hero h1 {
                        margin: 0;
                        font-size: 28px;
                        line-height: 1.1;
                    }

                    .hero p {
                        margin: 10px 0 0;
                        font-size: 13px;
                        line-height: 1.55;
                        max-width: 760px;
                        opacity: 0.94;
                    }

                    .meta-row {
                        display: flex;
                        justify-content: space-between;
                        gap: 16px;
                        margin-top: 14px;
                        color: var(--text-secondary);
                        font-size: 12px;
                    }

                    .section {
                        margin-top: 16px;
                        padding: 14px 16px;
                        border-radius: 16px;
                        background: var(--surface);
                        border: 1px solid var(--border);
                    }

                    .section-title {
                        margin: 0 0 10px;
                        font-size: 14px;
                        font-weight: 700;
                        color: var(--text-primary);
                    }

                    .chips {
                        display: flex;
                        flex-wrap: wrap;
                        gap: 8px;
                    }

                    .chip,
                    .empty-chip {
                        display: inline-flex;
                        align-items: center;
                        padding: 6px 10px;
                        border-radius: 999px;
                        font-size: 11px;
                        font-weight: 600;
                    }

                    .chip {
                        background: rgba(47, 91, 255, 0.08);
                        color: var(--primary-700);
                        border: 1px solid rgba(47, 91, 255, 0.15);
                    }

                    .empty-chip {
                        background: #F8FAFC;
                        color: var(--text-secondary);
                        border: 1px dashed var(--border);
                    }

                    .metrics {
                        display: grid;
                        grid-template-columns: repeat(4, minmax(0, 1fr));
                        gap: 12px;
                        margin-top: 16px;
                    }

                    .metric-card {
                        padding: 14px 14px 12px;
                        border-radius: 16px;
                        border: 1px solid var(--border);
                        background: linear-gradient(180deg, rgba(47, 91, 255, 0.06), rgba(255, 255, 255, 0.98));
                    }

                    .metric-label {
                        font-size: 11px;
                        letter-spacing: 0.14em;
                        text-transform: uppercase;
                        color: var(--text-secondary);
                    }

                    .metric-value {
                        margin-top: 8px;
                        font-size: 24px;
                        font-weight: 800;
                        color: var(--text-primary);
                    }

                    .metric-helper {
                        margin-top: 6px;
                        font-size: 12px;
                        line-height: 1.45;
                        color: var(--text-secondary);
                    }

                    table {
                        width: 100%;
                        border-collapse: collapse;
                        table-layout: fixed;
                    }

                    thead th {
                        padding: 10px 12px;
                        background: #EFF4FF;
                        color: var(--primary-900);
                        font-size: 11px;
                        font-weight: 800;
                        text-align: left;
                        letter-spacing: 0.1em;
                        text-transform: uppercase;
                        border-bottom: 1px solid var(--border);
                    }

                    tbody td {
                        padding: 10px 12px;
                        font-size: 12px;
                        line-height: 1.5;
                        color: var(--text-primary);
                        border-bottom: 1px solid #EAEFF7;
                        vertical-align: top;
                        word-break: break-word;
                    }

                    tbody tr:nth-child(even) td {
                        background: #FBFDFF;
                    }

                    .empty-state {
                        text-align: center;
                        color: var(--text-secondary);
                        padding: 20px 12px;
                    }

                    .footer {
                        margin-top: 14px;
                        display: flex;
                        justify-content: space-between;
                        font-size: 11px;
                        color: var(--text-secondary);
                    }

                    @page {
                        size: ${payload.landscape ? "A4 landscape" : "A4 portrait"};
                        margin: 0;
                    }
                </style>
            </head>
            <body>
                <div class="page">
                    <section class="hero">
                        <p class="eyebrow">Fund-Me reporting</p>
                        <h1>${escapeHtml(payload.title)}</h1>
                        <p>${escapeHtml(payload.subtitle)}</p>
                        <div class="meta-row">
                            <span>Generated ${escapeHtml(payload.generatedAt)}</span>
                            <span>${escapeHtml(payload.rowCountLabel)}</span>
                        </div>
                    </section>

                    <section class="section">
                        <h2 class="section-title">Applied filters</h2>
                        <div class="chips">${renderFilterChips(payload.filters)}</div>
                    </section>

                    <section class="metrics">
                        ${renderMetricCards(payload.metrics)}
                    </section>

                    <section class="section">
                        <h2 class="section-title">${escapeHtml(payload.tableTitle)}</h2>
                        ${renderTable(payload.columns, payload.rows)}
                    </section>

                    <div class="footer">
                        <span>Fund-Me Workplace Contribution System</span>
                        <span>Prepared for finance, operations, and audit follow-up.</span>
                    </div>
                </div>
            </body>
        </html>
    `;
}

async function generateReportPdfBuffer(payload) {
    const browser = await puppeteer.launch({
        headless: true,
        executablePath: env.puppeteerExecutablePath || undefined,
        args: ["--no-sandbox", "--disable-setuid-sandbox"]
    });

    try {
        const page = await browser.newPage();
        await page.setContent(buildReportHtml(payload), { waitUntil: "networkidle0" });

        const pdfBytes = await page.pdf({
            format: "A4",
            landscape: payload.landscape,
            printBackground: true,
            margin: {
                top: "0",
                right: "0",
                bottom: "0",
                left: "0"
            }
        });

        return Buffer.from(pdfBytes);
    } finally {
        await browser.close();
    }
}

module.exports = {
    generateReportPdfBuffer
};
