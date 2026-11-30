"use strict";
// Run after `npm run transpile`. The Cognigy tenant rejects a node field description that is too long ("Invalid value for field
// 'properties.nodes[n].fields[n].description'", seen on the 1.1.0 upload with a 224 character description; the longest that passed was 199).
// This keeps every field description under 200 characters so the upload is not refused.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { default: extension } = require("../build/module");

const MAX_DESCRIPTION_CHARS = 200;

test("every node field description is within the tenant's length limit", () => {
	const tooLong = [];
	for (const node of extension.nodes) {
		for (const field of node.fields || []) {
			if (typeof field.description === "string" && field.description.length > MAX_DESCRIPTION_CHARS) {
				tooLong.push(`${node.type}.${field.key} (${field.description.length} chars)`);
			}
		}
	}
	assert.deepEqual(tooLong, []);
});
