import http from "node:http";
import type { AddressInfo } from "node:net";

/** A stand-in for one product: it writes down every request, and answers each by `answer`, or never where that says null. */
export interface ProductStandIn {
  url: string;
  seen: Array<{ method: string; path: string; headers: http.IncomingHttpHeaders; body: string }>;
  answer: (path: string, headers: http.IncomingHttpHeaders) => { status: number; body: unknown } | null;
  close(): Promise<void>;
}

export async function productStandIn(answer: ProductStandIn["answer"], port = 0): Promise<ProductStandIn> {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (part) => { body += part; });
    req.on("end", () => {
      one.seen.push({ method: req.method ?? "", path: req.url ?? "", headers: req.headers, body });
      const said = one.answer(req.url ?? "", req.headers);
      if (said === null) return;
      res.writeHead(said.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(said.body));
    });
  });
  await new Promise<void>((ready) => server.listen(port, "127.0.0.1", ready));
  const one: ProductStandIn = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen: [], answer,
    close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
  return one;
}

/** 2026-01-02T03:04:05Z, as the engine writes a time. */
export const SINCE = 1767323045;
export const inForce = (more: object = {}) => ({ status: 200, body: { ok: true, record: "done", answer: { step: "stop_customer", stop: "s-1", since: SINCE, kept: true, ...more } } });
export const counted = (count: number) => ({ status: 200, body: { count } });

export const PRODUCT_ENV = [
  "ATHENA_ACHILLES_STOP_URL", "ATHENA_ACHILLES_STOP_CUSTOMERS", "ATHENA_ACHILLES_STOP_KEY_ACME", "ATHENA_ACHILLES_STOP_KEY_HARBOR_BANK", "ATHENA_ACHILLES_STOP_KEY_ACME_1",
  "ATHENA_REPLICA_URL", "ATHENA_REPLICA_READ_KEY", "ATHENA_REPLICA_BUILD_KEY", "ATHENA_REPLICA_STOP_KEY", "ATHENA_REPLICA_REFEREE_KEY", "ATHENA_REPLICA_KEEPER_KEY",
  "ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL",
];
export const clearProductEnv = () => { for (const name of PRODUCT_ENV) delete process.env[name]; };
