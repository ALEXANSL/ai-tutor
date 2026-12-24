/** Addresses and people of the demo stand (stand.mjs, seed.mjs). */
export const PORTS = { db: 54401, auth: 54402, rest: 54403, storage: 54404, gateway: 54400, app: 3100 };
export const EMAILS = { parent: "demo-parent@example.test", child: "demo-child@example.test" };
export const APP_URL = `http://127.0.0.1:${PORTS.app}`;
export const GATEWAY_URL = `http://127.0.0.1:${PORTS.gateway}`;
