import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import { metricsHandler, metricsMiddleware } from "../app/metrics.js";

class FakeResponse extends EventEmitter {
  constructor(statusCode = 200) {
    super();
    this.statusCode = statusCode;
    this.headers = {};
    this.body = "";
  }

  set(name, value) {
    this.headers[name.toLowerCase()] = value;
  }

  end(body = "") {
    this.body += body;
    this.emit("finish");
  }
}

function fakeRequest({ method = "GET", path = "/x", routePath = "/:code" } = {}) {
  return { method, path, baseUrl: "", route: routePath ? { path: routePath } : undefined };
}

test("metrics middleware records a completed request", async () => {
  const req = fakeRequest({ method: "GET", routePath: "/probe-ok" });
  const res = new FakeResponse(302);

  await new Promise((resolve) => {
    metricsMiddleware(req, res, resolve);
    res.emit("finish");
  });

  const response = new FakeResponse();
  await metricsHandler({}, response);

  assert.match(
    response.body,
    /http_requests_total\{method="GET",route="\/probe-ok",status="302"\} 1/,
  );
});

test("metrics middleware labels unmatched routes", async () => {
  const req = fakeRequest({ method: "POST", routePath: null });
  const res = new FakeResponse(404);

  await new Promise((resolve) => {
    metricsMiddleware(req, res, resolve);
    res.emit("finish");
  });

  const response = new FakeResponse();
  await metricsHandler({}, response);

  assert.match(
    response.body,
    /http_requests_total\{method="POST",route="unmatched",status="404"\} 1/,
  );
});

test("metrics handler returns prometheus content and default metrics", async () => {
  const response = new FakeResponse();

  await metricsHandler({}, response);

  assert.match(response.headers["content-type"], /text\/plain/);
  assert.match(response.body, /process_cpu_user_seconds_total/);
});
