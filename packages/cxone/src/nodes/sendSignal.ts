import { createNodeDescriptor, INodeFunctionBaseParams } from "@cognigy/extension-tools";
import axios from "axios";
import { ICxoneAuthCache } from "../lib/cxoneAuth";
import { DEFAULT_TIMEOUT_MS, resolveTimeout, toFailure } from "../lib/cxoneErrors";

const SIGNAL_PATH = "/incontactapi/services/v33.0/interactions";

export interface ISendSignalParams extends INodeFunctionBaseParams {
	config: {
		// Auth
		cacheStorageType: "context" | "input";
		cacheKey: string;
		// Signal
		contactId: string;
		p1?: string;
		p2?: string;
		p3?: string;
		p4?: string;
		p5?: string;
		p6?: string;
		p7?: string;
		p8?: string;
		p9?: string;
		// Output
		storageType: "context" | "input";
		storageKey: string;
		// Advanced
		timeoutMs?: number;
	};
}

export const sendSignal = createNodeDescriptor({
	type: "sendSignal",
	defaultLabel: "Send Signal",
	summary: "Send a CXone Signal API call to an active interaction",
	tags: ["service"],
	fields: [
		// --- Auth ---
		{
			key: "cacheStorageType",
			label: "Token Cache Location",
			type: "select",
			defaultValue: "context",
			params: {
				options: [
					{ label: "context", value: "context" },
					{ label: "input", value: "input" }
				],
				required: true
			},
			description: "Where to read the auth cache written by the Get Token node"
		},
		{
			key: "cacheKey",
			label: "Token Cache Key",
			type: "cognigyText",
			defaultValue: "cxoneToken",
			params: { required: true }
		},
		// --- Signal ---
		{
			key: "contactId",
			label: "Contact ID",
			type: "cognigyText",
			params: { required: true },
			description: "The active interaction / contact ID to signal"
		},
		{
			key: "p1",
			label: "p1",
			type: "cognigyText",
			description: "Optional signal parameter 1"
		},
		{
			key: "p2",
			label: "p2",
			type: "cognigyText",
			description: "Optional signal parameter 2"
		},
		{
			key: "p3",
			label: "p3",
			type: "cognigyText",
			description: "Optional signal parameter 3"
		},
		{
			key: "p4",
			label: "p4",
			type: "cognigyText",
			description: "Optional signal parameter 4"
		},
		{
			key: "p5",
			label: "p5",
			type: "cognigyText",
			description: "Optional signal parameter 5"
		},
		{
			key: "p6",
			label: "p6",
			type: "cognigyText",
			description: "Optional signal parameter 6"
		},
		{
			key: "p7",
			label: "p7",
			type: "cognigyText",
			description: "Optional signal parameter 7"
		},
		{
			key: "p8",
			label: "p8",
			type: "cognigyText",
			description: "Optional signal parameter 8"
		},
		{
			key: "p9",
			label: "p9",
			type: "cognigyText",
			description: "Optional signal parameter 9"
		},
		// --- Output ---
		{
			key: "storageType",
			label: "Store Response In",
			type: "select",
			defaultValue: "context",
			params: {
				options: [
					{ label: "context", value: "context" },
					{ label: "input", value: "input" }
				],
				required: true
			}
		},
		{
			key: "storageKey",
			label: "Storage Key",
			type: "cognigyText",
			defaultValue: "signalResponse",
			params: { required: true },
			description: "With an Error branch, a failed signal stores ok false, status and message here instead of the response."
		},
		// --- Advanced ---
		{
			key: "timeoutMs",
			label: "Request Timeout (ms)",
			type: "number",
			defaultValue: DEFAULT_TIMEOUT_MS,
			description: "Maximum time to wait for the CXone signal request. A timeout is treated as a failure."
		}
	],
	sections: [
		{
			key: "authSection",
			label: "Authentication",
			defaultCollapsed: false,
			fields: ["cacheStorageType", "cacheKey"]
		},
		{
			key: "signalSection",
			label: "Signal",
			defaultCollapsed: false,
			fields: ["contactId"]
		},
		{
			key: "parametersSection",
			label: "Parameters (p1–p9)",
			defaultCollapsed: true,
			fields: ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"]
		},
		{
			key: "outputSection",
			label: "Output",
			defaultCollapsed: false,
			fields: ["storageType", "storageKey"]
		},
		{
			key: "advancedSection",
			label: "Advanced",
			defaultCollapsed: true,
			fields: ["timeoutMs"]
		}
	],
	form: [
		{ type: "section", key: "authSection" },
		{ type: "section", key: "signalSection" },
		{ type: "section", key: "parametersSection" },
		{ type: "section", key: "outputSection" },
		{ type: "section", key: "advancedSection" }
	],
	preview: {
		type: "text",
		key: "contactId"
	},
	dependencies: {
		children: ["sendSignalSuccess", "sendSignalError"]
	},
	function: async ({ cognigy, config: rawConfig, childConfigs }: INodeFunctionBaseParams) => {
		const { api, context, input } = cognigy;
		const {
			cacheStorageType,
			cacheKey,
			contactId,
			p1, p2, p3, p4, p5, p6, p7, p8, p9,
			storageType,
			storageKey,
			timeoutMs: rawTimeout
		} = rawConfig as ISendSignalParams["config"];

		const log = (msg: string) => api.log("info", `CXone Send Signal: ${msg}`);

		const timeoutMs = resolveTimeout(rawTimeout);

		const save = (value: unknown) => {
			if (storageType === "context") {
				context[storageKey] = value;
			} else {
				// @ts-ignore
				api.addToInput(storageKey, value);
			}
		};

		try {
			// Read auth cache written by Get Token node
			const cacheStore = cacheStorageType === "context" ? context : input;
			const cache: ICxoneAuthCache = (cacheStore[cacheKey] as ICxoneAuthCache) || {};

			if (!cache.token) {
				throw new Error("CXone Send Signal: no auth token in cache — run Get Token node first");
			}
			if (!cache.apiBaseUrl) {
				throw new Error("CXone Send Signal: apiBaseUrl missing from auth cache");
			}

			// Build signal URL with optional query parameters
			const baseUrl = `${cache.apiBaseUrl}${SIGNAL_PATH}/${contactId}/signal`;
			const paramValues = [p1, p2, p3, p4, p5, p6, p7, p8, p9];
			const queryParts = paramValues
				.map((v, i) => (v && v.trim() !== "" ? `p${i + 1}=${encodeURIComponent(v)}` : null))
				.filter(Boolean);

			const url = queryParts.length > 0 ? `${baseUrl}?${queryParts.join("&")}` : baseUrl;

			log(`signalling contact ${contactId}`);

			const response = await axios.post(url, {}, {
				timeout: timeoutMs,
				headers: {
					Authorization: `Bearer ${cache.token}`,
					Accept: "application/json"
				}
			});

			const result = response.data || {};
			log("signal sent");

			save(result);
		} catch (err: any) {
			// Nodes created before the Error branch existed have no Error child: keep the old behaviour.
			const errorChild = (childConfigs || []).find((child) => child.type === "sendSignalError");
			if (!errorChild) throw err;

			const failure = toFailure(err, timeoutMs);
			api.log("error", `CXone Send Signal: failed — status ${failure.status === null ? "N/A" : failure.status}, ${failure.message}`);
			save(failure);
			api.setNextNode(errorChild.id);
			return;
		}

		// Nodes with a Success child always route to it. Older nodes (no Success child) just continue after the node.
		const successChild = (childConfigs || []).find((child) => child.type === "sendSignalSuccess");
		if (successChild) api.setNextNode(successChild.id);
	}
});

export const sendSignalSuccess = createNodeDescriptor({
	type: "sendSignalSuccess",
	parentType: "sendSignal",
	defaultLabel: "Success",

	appearance: {
		color: "#27ae60",
		textColor: "white",
		variant: "mini"
	},

	constraints: {
		editable: false,
		deletable: true,
		collapsable: true,
		creatable: true,
		movable: false,
		placement: {
			predecessor: {
				whitelist: []
			}
		}
	}
});

export const sendSignalError = createNodeDescriptor({
	type: "sendSignalError",
	parentType: "sendSignal",
	defaultLabel: "Error",

	appearance: {
		color: "#e74c3c",
		textColor: "white",
		variant: "mini"
	},

	constraints: {
		editable: false,
		deletable: true,
		collapsable: true,
		creatable: true,
		movable: false,
		placement: {
			predecessor: {
				whitelist: []
			}
		}
	}
});
