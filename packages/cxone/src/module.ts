import { createExtension } from "@cognigy/extension-tools";

/* nodes */
import { getToken, getTokenError } from "./nodes/getToken";
import { getChunks } from "./nodes/getChunks";
import { sendSignal, sendSignalError } from "./nodes/sendSignal";
import { startScript } from "./nodes/startScript";
import { cxoneRichRaw, cxoneRichRawDefault, cxoneRichRawNotCxone } from "./nodes/cxoneRichRaw";

/* connections */
import { cxoneAuth } from "./connections/cxoneAuth";

export default createExtension({
	nodes: [
		getToken,
		getChunks,
		sendSignal,
		startScript,
		cxoneRichRaw,
		cxoneRichRawDefault,
		cxoneRichRawNotCxone,
		getTokenError,
		sendSignalError
	],

	connections: [
		cxoneAuth
	],

	options: {
		label: "CXone"
	}
});
