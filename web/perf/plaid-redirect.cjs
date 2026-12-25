// Lab only: loaded with `node --require` so the Plaid SDK talks to perf/fakes.mjs.
// Lives outside src/ on purpose: production code has no way to redirect bank traffic.
const http = require("node:http");
const https = require("node:https");
const port = Number(process.env.PERF_PLAID_PORT);
if (!port) throw new Error("PERF_PLAID_PORT is required");
const realRequest = https.request;
https.request = function (options, ...rest) {
  const host = options && (options.hostname || options.host);
  if (typeof host === "string" && host.endsWith("plaid.com")) {
    return http.request(
      { ...options, protocol: "http:", hostname: "127.0.0.1", host: "127.0.0.1", port, agent: undefined },
      ...rest,
    );
  }
  return realRequest.call(this, options, ...rest);
};
