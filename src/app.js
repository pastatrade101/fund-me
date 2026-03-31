const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

const env = require("./config/env");
const routes = require("./routes");
const requestContext = require("./middleware/request-context");
const notFoundHandler = require("./middleware/not-found");
const errorHandler = require("./middleware/error-handler");
const contributionPaymentController = require("./modules/contribution-payments/contribution-payments.controller");

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(requestContext);
app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(
    cors({
        origin(origin, callback) {
            if (!origin || env.corsOrigins.includes(origin)) {
                return callback(null, true);
            }

            return callback(new Error(`Origin not allowed by CORS: ${origin}`));
        },
        credentials: true
    })
);
app.post(
    `${env.apiPrefix}/contribution-payments/snippe/webhook`,
    express.raw({ type: ["application/json", "application/*+json"] }),
    contributionPaymentController.handleSnippeWebhook
);
app.use(express.json({ limit: env.bodyLimit }));
app.use(express.urlencoded({ extended: false, limit: env.bodyLimit }));
app.use(morgan(env.nodeEnv === "production" ? "combined" : "dev"));

app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "fund-me-backend",
        timestamp: new Date().toISOString()
    });
});

app.use(env.apiPrefix, routes);
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
