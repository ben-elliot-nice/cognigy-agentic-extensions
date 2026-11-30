import { ensureCxoneAuth, ICxoneAuthCache } from "../lib/cxoneAuth";
import { createNodeDescriptor, INodeFunctionBaseParams } from "@cognigy/extension-tools";
import { DEFAULT_TIMEOUT_MS, resolveTimeout, toFailure } from "../lib/cxoneErrors";

export interface IGetTokenParams extends INodeFunctionBaseParams {
	config: {
		authConnection: {
			clientId: string;
			clientSecret: string;
			cxoneUsername: string;
			cxonePassword: string;
		};
		storageType: "context" | "input";
		storageKey: string;
		timeoutMs?: number;
	};
}

export const getToken = createNodeDescriptor({
	type: "getToken",
	defaultLabel: "Get Token",
	summary: "Authenticate with CXone and cache the token, tenant ID, and API base URL",
	tags: ["service"],
	fields: [
		{
			key: "authConnection",
			label: "CXone Auth",
			type: "connection",
			params: {
				connectionType: "cxone-auth",
				required: true
			}
		},
		{
			key: "storageType",
			label: "Store In",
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
			defaultValue: "cxoneToken",
			params: { required: true },
			description: "Key for the auth cache: token, tenantId, apiBaseUrl, tokenEndpoint. On failure, with an Error branch, ok false, status and message are stored here."
		},
		{
			key: "timeoutMs",
			label: "Request Timeout (ms)",
			type: "number",
			defaultValue: DEFAULT_TIMEOUT_MS,
			description: "Maximum time to wait for each CXone HTTP request. A timeout is treated as a failure."
		}
	],
	sections: [
		{
			key: "auth",
			label: "Authentication",
			defaultCollapsed: false,
			fields: ["authConnection"]
		},
		{
			key: "storage",
			label: "Storage",
			defaultCollapsed: false,
			fields: ["storageType", "storageKey"]
		},
		{
			key: "advanced",
			label: "Advanced",
			defaultCollapsed: true,
			fields: ["timeoutMs"]
		}
	],
	form: [
		{ type: "section", key: "auth" },
		{ type: "section", key: "storage" },
		{ type: "section", key: "advanced" }
	],
	preview: {
		type: "text",
		key: "storageKey"
	},
	dependencies: {
		children: ["getTokenSuccess", "getTokenError"]
	},
	function: async ({ cognigy, config: rawConfig, childConfigs }: INodeFunctionBaseParams) => {
		const { api, context, input } = cognigy;
		const { authConnection, storageType, storageKey, timeoutMs: rawTimeout } = rawConfig as IGetTokenParams["config"];
		const timeoutMs = resolveTimeout(rawTimeout);

		const store = storageType === "context" ? context : input;
		const cache: ICxoneAuthCache = (store[storageKey] as ICxoneAuthCache) || {};

		const save = (value: unknown) => {
			if (storageType === "context") {
				context[storageKey] = value;
			} else {
				// @ts-ignore
				api.addToInput(storageKey, value);
			}
		};

		try {
			await ensureCxoneAuth(cache, authConnection, (msg) => api.log("info", `CXone: ${msg}`), timeoutMs);
			save(cache);
		} catch (err: any) {
			// Nodes created before the Error branch existed have no Error child: keep the old behaviour.
			const errorChild = (childConfigs || []).find((child) => child.type === "getTokenError");
			if (!errorChild) throw err;

			const failure = toFailure(err, timeoutMs);
			api.log("error", `CXone: Get Token failed — status ${failure.status === null ? "N/A" : failure.status}, ${failure.message}`);
			save(failure);
			api.setNextNode(errorChild.id);
			return;
		}

		// Nodes with a Success child always route to it. Older nodes (no Success child) just continue after the node.
		const successChild = (childConfigs || []).find((child) => child.type === "getTokenSuccess");
		if (successChild) api.setNextNode(successChild.id);
	}
});

export const getTokenSuccess = createNodeDescriptor({
	type: "getTokenSuccess",
	parentType: "getToken",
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

export const getTokenError = createNodeDescriptor({
	type: "getTokenError",
	parentType: "getToken",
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
