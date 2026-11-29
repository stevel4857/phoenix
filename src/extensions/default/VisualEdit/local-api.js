/*
 * GNU AGPL-3.0 License
 *
 * Copyright (c) 2026 Phoenix Code contributors
 *
 * Loopback API for Visual Edit. The open editor publishes the current HTML
 * and selection, then applies edits an outside assistant posts here.
 * The model proxy forwards one chat completion and does not store the key.
 *
 *   GET  /visual-edit-api
 *   GET  /visual-edit-api/context
 *   POST /visual-edit-api/context
 *   GET  /visual-edit-api/wait
 *   POST /visual-edit-api/apply
 *   POST /visual-edit-api/finish
 *   POST /visual-edit-api/complete
 */
const http = require("http");
const https = require("https");
const { URL } = require("url");

const MAX_BODY = 1500000;
const WAIT_MS = 20000;
const APPLY_MS = 25000;

/**
 * @return {{setContext: function, getContext: function, wait: function,
 *   enqueue: function, finish: function}}
 */
function createHub() {
    let context = { connected: false };
    let nextId = 1;
    const pending = [];
    const waiters = [];

    function wake() {
        if (!pending.length || !waiters.length) {
            return;
        }
        const job = pending[0];
        const waiter = waiters.shift();
        waiter({ job: { id: job.id, edits: job.edits } });
    }

    return {
        setContext: function (value) {
            const next = value && typeof value === "object" ? value : {};
            delete next.apiKey;
            delete next.authorization;
            next.connected = true;
            context = next;
        },
        getContext: function () {
            return context;
        },
        wait: function () {
            if (pending.length) {
                const job = pending[0];
                return Promise.resolve({ job: { id: job.id, edits: job.edits } });
            }
            return new Promise(function (resolve) {
                const timer = setTimeout(function () {
                    const index = waiters.indexOf(done);
                    if (index >= 0) {
                        waiters.splice(index, 1);
                    }
                    resolve({ job: null });
                }, WAIT_MS);
                function done(payload) {
                    clearTimeout(timer);
                    resolve(payload);
                }
                waiters.push(done);
            });
        },
        enqueue: function (edits) {
            return new Promise(function (resolve) {
                const job = { id: nextId++, edits: edits, resolve: resolve, timer: null };
                job.timer = setTimeout(function () {
                    const index = pending.indexOf(job);
                    if (index >= 0) {
                        pending.splice(index, 1);
                    }
                    resolve({ ok: false, error: "editor-not-connected" });
                }, APPLY_MS);
                pending.push(job);
                wake();
            });
        },
        finish: function (id, result) {
            const index = pending.findIndex(function (job) {
                return job.id === id;
            });
            if (index < 0) {
                return false;
            }
            const job = pending.splice(index, 1)[0];
            clearTimeout(job.timer);
            job.resolve(result || { ok: false });
            return true;
        }
    };
}

/**
 * @param {http.IncomingMessage} req
 * @return {boolean}
 */
function isLoopback(req) {
    const address = (req.socket && req.socket.remoteAddress) || "";
    return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

/**
 * @param {http.IncomingMessage} req
 * @return {Promise<string>}
 */
function readBody(req) {
    return new Promise(function (resolve, reject) {
        const chunks = [];
        let size = 0;
        req.on("data", function (chunk) {
            size += chunk.length;
            if (size > MAX_BODY) {
                reject(new Error("too-large"));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", function () {
            resolve(Buffer.concat(chunks).toString("utf8"));
        });
        req.on("error", reject);
    });
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {Object} body
 */
function sendJson(res, status, body) {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "http://127.0.0.1:8000"
    });
    res.end(payload);
}

const FORWARDED_HEADERS = {
    "content-type": true,
    "authorization": true,
    "x-api-key": true,
    "anthropic-version": true
};

/**
 * Forward one request. Headers may carry a key; they are not logged or stored.
 * @param {{url: string, method: string, headers: Object.<string, string>, body: ?Object}} spec
 * @return {Promise<{ok: boolean, status: number, body: string}>}
 */
function forwardRequest(spec) {
    const parsed = new URL(spec.url);
    const method = spec.method === "GET" ? "GET" : "POST";
    const payload = method === "GET" ? null : JSON.stringify(spec.body || {});
    const headers = {};
    const incoming = spec.headers || {};
    Object.keys(incoming).forEach(function (name) {
        if (FORWARDED_HEADERS[name.toLowerCase()] && typeof incoming[name] === "string") {
            headers[name] = incoming[name];
        }
    });
    if (payload) {
        headers["Content-Type"] = headers["Content-Type"] || "application/json";
        headers["Content-Length"] = Buffer.byteLength(payload);
    }
    const transport = parsed.protocol === "https:" ? https : http;
    return new Promise(function (resolve, reject) {
        const request = transport.request({
            protocol: parsed.protocol,
            hostname: parsed.hostname,
            port: parsed.port,
            path: parsed.pathname + parsed.search,
            method: method,
            headers: headers,
            timeout: 60000
        }, function (response) {
            const chunks = [];
            response.on("data", function (chunk) {
                chunks.push(chunk);
            });
            response.on("end", function () {
                resolve({
                    ok: response.statusCode >= 200 && response.statusCode < 300,
                    status: response.statusCode,
                    body: Buffer.concat(chunks).toString("utf8")
                });
            });
        });
        request.on("timeout", function () {
            request.destroy(new Error("timeout"));
        });
        request.on("error", reject);
        if (payload) {
            request.end(payload);
        } else {
            request.end();
        }
    });
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {{setContext: function, getContext: function, wait: function, enqueue: function, finish: function}} hub
 */
function handle(req, res, hub) {
    if (!isLoopback(req)) {
        sendJson(res, 403, { error: "loopback-only" });
        return;
    }
    const route = (req.url || "").split("?")[0].replace(/\/$/, "") || "/visual-edit-api";
    if (req.method === "GET" && route === "/visual-edit-api") {
        sendJson(res, 200, {
            name: "visual-edit",
            routes: ["context", "wait", "apply", "finish", "complete", "forward"]
        });
        return;
    }
    if (req.method === "GET" && route === "/visual-edit-api/context") {
        sendJson(res, 200, hub.getContext());
        return;
    }
    if (req.method === "GET" && route === "/visual-edit-api/wait") {
        hub.wait().then(function (payload) {
            sendJson(res, 200, payload);
        });
        return;
    }
    if (req.method !== "POST") {
        sendJson(res, 405, { error: "method" });
        return;
    }
    readBody(req).then(function (raw) {
        let body = {};
        if (raw) {
            body = JSON.parse(raw);
        }
        if (route === "/visual-edit-api/context") {
            hub.setContext(body);
            sendJson(res, 200, { ok: true });
            return;
        }
        if (route === "/visual-edit-api/apply") {
            if (!Array.isArray(body.edits)) {
                sendJson(res, 400, { error: "edits" });
                return;
            }
            hub.enqueue(body.edits).then(function (result) {
                sendJson(res, 200, result);
            });
            return;
        }
        if (route === "/visual-edit-api/finish") {
            const done = hub.finish(body.id, body.result);
            sendJson(res, done ? 200 : 404, { ok: done });
            return;
        }
        if (route === "/visual-edit-api/complete") {
            const target = String(body.url || "");
            if (!/^https?:\/\//i.test(target) || !Array.isArray(body.messages)) {
                sendJson(res, 400, { error: "complete" });
                return;
            }
            const headers = { "content-type": "application/json" };
            if (body.apiKey) {
                headers.authorization = "Bearer " + String(body.apiKey);
            }
            forwardRequest({
                url: target,
                method: "POST",
                headers: headers,
                body: { model: body.model, messages: body.messages, temperature: 0.2 }
            }).then(function (result) {
                sendJson(res, 200, result);
            }).catch(function () {
                sendJson(res, 502, { ok: false, error: "upstream" });
            });
            return;
        }
        if (route === "/visual-edit-api/forward") {
            const target = String(body.url || "");
            if (!/^https?:\/\//i.test(target)) {
                sendJson(res, 400, { error: "forward" });
                return;
            }
            forwardRequest(body).then(function (result) {
                sendJson(res, 200, result);
            }).catch(function () {
                sendJson(res, 502, { ok: false, error: "upstream" });
            });
            return;
        }
        sendJson(res, 404, { error: "not-found" });
    }).catch(function () {
        if (!res.headersSent) {
            sendJson(res, 400, { error: "bad-body" });
        }
    });
}

const hub = createHub();

module.exports = {
    createHub: createHub,
    handle: function (req, res) {
        handle(req, res, hub);
    }
};
