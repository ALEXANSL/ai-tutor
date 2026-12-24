/** Addresses and people of the demo stand (stand.mjs, seed.mjs). */
export const PORTS = { db: 54401, auth: 54402, rest: 54403, storage: 54404, gateway: 54400, app: 3100 };
export const EMAILS = { parent: "demo-parent@example.com", child: "demo-child@example.com" };
/** `localhost`, because that is what `next dev` takes itself for: from 127.0.0.1 every same-origin check would refuse to save. */
export const APP_URL = `http://localhost:${PORTS.app}`;
export const GATEWAY_URL = `http://127.0.0.1:${PORTS.gateway}`;
