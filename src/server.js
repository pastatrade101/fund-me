require("dotenv").config();

const http = require("http");

const app = require("./app");
const env = require("./config/env");

const server = http.createServer(app);

server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
        console.error(`Port ${env.port} is already in use.`);
    } else {
        console.error("Fund-Me backend failed to start:", error);
    }

    process.exit(1);
});

server.listen(env.port, env.host, () => {
    console.log(`Fund-Me backend listening on http://${env.host}:${env.port}`);
});
