"use strict";
// Run after `npm run transpile`. Uses Node's built-in test runner; axios is mocked, nothing touches the network.
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");

const axiosPath = require.resolve("axios");
let handlers = { get: null, post: null };
const mock = {
	get: (...a) => handlers.get(...a),
	post: (...a) => handlers.post(...a)
};
mock.default = mock;
require.cache[axiosPath] = { id: axiosPath, filename: axiosPath, loaded: true, exports: mock };

const { getToken } = require("../build/nodes/getToken");
const { sendSignal } = require("../build/nodes/sendSignal");
const { default: extension } = require("../build/module");

const futureJwt = (extra = {}) => {
	const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, tenantId: "t1", ...extra })).toString("base64");
	return `h.${payload}.s`;
};

function makeCognigy(context = {}, input = {}) {
	const logs = [];
	const calls = { next: [] };
	return {
		logs, calls, context, input,
		api: {
			log: (level, msg) => logs.push({ level, msg }),
			setNextNode: (id) => calls.next.push(id),
			addToInput: (k, v) => { input[k] = v; }
		}
	};
}

const run = (node, cognigy, config, childConfigs) =>
	node.function({ cognigy: { api: cognigy.api, context: cognigy.context, input: cognigy.input }, config, childConfigs });

const creds = { clientId: "id", clientSecret: "SECRET", cxoneUsername: "u", cxonePassword: "PASSWORD" };
const tokenCfg = { authConnection: creds, storageType: "context", storageKey: "cxoneToken" };
const errChild = [{ id: "err-1", type: "getTokenError", config: {} }];
const sigErrChild = [{ id: "err-2", type: "sendSignalError", config: {} }];
const sigCfg = { cacheStorageType: "context", cacheKey: "cxoneToken", contactId: "123", storageType: "context", storageKey: "signalResponse" };
const goodCache = () => ({ token: futureJwt(), apiBaseUrl: "https://api.example", tenantId: "t1" });

beforeEach(() => { handlers = { get: null, post: null }; });

test("module registers Success and Error children", () => {
	const types = extension.nodes.map((n) => n.type);
	assert.ok(types.includes("getTokenError"));
	assert.ok(types.includes("sendSignalError"));
	assert.ok(types.includes("getTokenSuccess"));
	assert.ok(types.includes("sendSignalSuccess"));
	assert.deepEqual(getToken.dependencies.children, ["getTokenSuccess", "getTokenError"]);
	assert.deepEqual(sendSignal.dependencies.children, ["sendSignalSuccess", "sendSignalError"]);
});

test("getToken success: unchanged cache shape, no branch taken, timeout passed to every request", async () => {
	const seen = [];
	handlers.get = async (url, opts) => { seen.push(opts.timeout); return { data: url.includes("openid") ? { token_endpoint: "https://tok" } : { api_endpoint: "https://api.example" } }; };
	handlers.post = async (url, body, opts) => { seen.push(opts.timeout); return { data: { access_token: futureJwt() } }; };
	const c = makeCognigy();
	await run(getToken, c, tokenCfg, errChild);
	assert.deepEqual(Object.keys(c.context.cxoneToken).sort(), ["apiBaseUrl", "tenantId", "token", "tokenEndpoint"]);
	assert.equal(c.context.cxoneToken.ok, undefined);
	assert.deepEqual(c.calls.next, []);
	assert.deepEqual(seen, [8000, 8000, 8000]);
});

test("getToken failure with Error child: stores failure, routes, logs without secrets", async () => {
	handlers.get = async () => ({ data: { token_endpoint: "https://tok" } });
	handlers.post = async () => { const e = new Error("Request failed with status code 401"); e.response = { status: 401, data: { secret: "PASSWORD" } }; throw e; };
	const c = makeCognigy();
	await run(getToken, c, tokenCfg, errChild);
	assert.deepEqual(c.context.cxoneToken, { ok: false, status: 401, message: "Request failed with status code 401" });
	assert.deepEqual(c.calls.next, ["err-1"]);
	assert.equal(c.logs.filter((l) => l.level === "error").length, 1);
	const all = JSON.stringify(c.logs);
	assert.ok(!all.includes("SECRET") && !all.includes("PASSWORD"));
});

test("getToken failure with no Error child rethrows the original error", async () => {
	const boom = new Error("boom");
	handlers.get = async () => { throw boom; };
	const c = makeCognigy();
	await assert.rejects(() => run(getToken, c, tokenCfg, []), (e) => e === boom);
	assert.deepEqual(c.calls.next, []);
	assert.equal(c.context.cxoneToken, undefined);
});

test("getToken timeout becomes failure with status null", async () => {
	handlers.get = async () => { const e = new Error("timeout of 8000ms exceeded"); e.code = "ECONNABORTED"; throw e; };
	const c = makeCognigy();
	await run(getToken, c, { ...tokenCfg, timeoutMs: 1500 }, errChild);
	assert.deepEqual(c.context.cxoneToken, { ok: false, status: null, message: "CXone request timed out after 1500ms" });
	assert.deepEqual(c.calls.next, ["err-1"]);
});

test("getToken stores failure in input when storageType is input", async () => {
	handlers.get = async () => { throw new Error("nope"); };
	const c = makeCognigy();
	await run(getToken, c, { ...tokenCfg, storageType: "input" }, errChild);
	assert.deepEqual(c.input.cxoneToken, { ok: false, status: null, message: "nope" });
});

test("sendSignal success: stores response unchanged, no branch, timeout set", async () => {
	let timeout;
	handlers.post = async (url, body, opts) => { timeout = opts.timeout; return { data: { sent: true } }; };
	const c = makeCognigy({ cxoneToken: goodCache() });
	await run(sendSignal, c, sigCfg, sigErrChild);
	assert.deepEqual(c.context.signalResponse, { sent: true });
	assert.deepEqual(c.calls.next, []);
	assert.equal(timeout, 8000);
});

test("sendSignal failure with Error child: stores failure and routes", async () => {
	handlers.post = async () => { const e = new Error("Request failed with status code 500"); e.response = { status: 500 }; throw e; };
	const c = makeCognigy({ cxoneToken: goodCache() });
	await run(sendSignal, c, sigCfg, sigErrChild);
	assert.deepEqual(c.context.signalResponse, { ok: false, status: 500, message: "Request failed with status code 500" });
	assert.deepEqual(c.calls.next, ["err-2"]);
	assert.ok(!JSON.stringify(c.logs).includes("Bearer"));
});

test("sendSignal missing token goes down the Error branch; without child it rethrows", async () => {
	const c = makeCognigy({});
	await run(sendSignal, c, sigCfg, sigErrChild);
	assert.equal(c.context.signalResponse.ok, false);
	assert.equal(c.context.signalResponse.status, null);
	assert.deepEqual(c.calls.next, ["err-2"]);
	await assert.rejects(() => run(sendSignal, makeCognigy({}), sigCfg, []), /no auth token in cache/);
});

test("sendSignal timeout becomes failure", async () => {
	handlers.post = async () => { const e = new Error("timeout of 8000ms exceeded"); e.code = "ECONNABORTED"; throw e; };
	const c = makeCognigy({ cxoneToken: goodCache() }, {});
	await run(sendSignal, c, { ...sigCfg, storageType: "input" }, sigErrChild);
	assert.deepEqual(c.input.signalResponse, { ok: false, status: null, message: "CXone request timed out after 8000ms" });
});

// ---- Compatibility matrix: three kinds of node already or newly in flows ----
// (a) no children (1.0.x), (b) Error child only (1.1.0/1.1.1), (c) Success and Error children (1.1.2+)

const getTokenBoth = [{ id: "ok-1", type: "getTokenSuccess", config: {} }, ...errChild];
const sendSignalBoth = [{ id: "ok-2", type: "sendSignalSuccess", config: {} }, ...sigErrChild];

const okGetToken = () => {
	handlers.get = async (url) => ({ data: url.includes("openid") ? { token_endpoint: "https://tok" } : { api_endpoint: "https://api.example" } });
	handlers.post = async () => ({ data: { access_token: futureJwt() } });
};
const badGetToken = () => { handlers.get = async () => { const e = new Error("Request failed with status code 503"); e.response = { status: 503 }; throw e; }; };
const okSignal = () => { handlers.post = async () => ({ data: { sent: true } }); };
const badSignal = () => { handlers.post = async () => { const e = new Error("Request failed with status code 503"); e.response = { status: 503 }; throw e; }; };

const kinds = [
	{ name: "getToken", node: getToken, cfg: tokenCfg, key: "cxoneToken", ctx: () => ({}), ok: okGetToken, bad: badGetToken, both: getTokenBoth, errOnly: errChild, errId: "err-1", okId: "ok-1" },
	{ name: "sendSignal", node: sendSignal, cfg: sigCfg, key: "signalResponse", ctx: () => ({ cxoneToken: goodCache() }), ok: okSignal, bad: badSignal, both: sendSignalBoth, errOnly: sigErrChild, errId: "err-2", okId: "ok-2" }
];
const failure503 = { ok: false, status: 503, message: "Request failed with status code 503" };

for (const k of kinds) {
	test(`${k.name} (c) both children: success routes to Success only, stored shape unchanged`, async () => {
		k.ok();
		const c = makeCognigy(k.ctx());
		await run(k.node, c, k.cfg, k.both);
		assert.deepEqual(c.calls.next, [k.okId]);
		assert.equal(c.context[k.key].ok, undefined);
	});

	test(`${k.name} (c) both children: failure routes to Error only, failure shape stored`, async () => {
		k.bad();
		const c = makeCognigy(k.ctx());
		await run(k.node, c, k.cfg, k.both);
		assert.deepEqual(c.calls.next, [k.errId]);
		assert.deepEqual(c.context[k.key], failure503);
	});

	test(`${k.name} (b) Error child only: success does not call setNextNode, failure routes to Error`, async () => {
		k.ok();
		const c1 = makeCognigy(k.ctx());
		await run(k.node, c1, k.cfg, k.errOnly);
		assert.deepEqual(c1.calls.next, []);
		k.bad();
		const c2 = makeCognigy(k.ctx());
		await run(k.node, c2, k.cfg, k.errOnly);
		assert.deepEqual(c2.calls.next, [k.errId]);
		assert.deepEqual(c2.context[k.key], failure503);
	});

	test(`${k.name} (a) no children: success does not call setNextNode, failure rethrows`, async () => {
		k.ok();
		const c1 = makeCognigy(k.ctx());
		await run(k.node, c1, k.cfg, []);
		assert.deepEqual(c1.calls.next, []);
		k.bad();
		const c2 = makeCognigy(k.ctx());
		await assert.rejects(() => run(k.node, c2, k.cfg, []), /503/);
		assert.deepEqual(c2.calls.next, []);
	});

	test(`${k.name} Success child only: success routes to Success, failure rethrows`, async () => {
		const only = k.both.filter((x) => x.type.endsWith("Success"));
		k.ok();
		const c1 = makeCognigy(k.ctx());
		await run(k.node, c1, k.cfg, only);
		assert.deepEqual(c1.calls.next, [k.okId]);
		k.bad();
		await assert.rejects(() => run(k.node, makeCognigy(k.ctx()), k.cfg, only), /503/);
	});
}
