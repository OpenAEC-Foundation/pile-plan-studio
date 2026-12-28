import { saveElsewhere } from "../../openaec-kit/session.ts";

/** The app has the text of the example it just opened, so nothing in it is unsaved until the first edit. */
export const keepSample = () => saveElsewhere("ifcx", async () => undefined);
