import type { DurableObjectNamespace, DurableObjectState } from "@cloudflare/workers-types";

// Isolated SIT receiver. No production credentials, marketplace calls or inventory bindings.
type TestEnv = { RECEIPTS: DurableObjectNamespace; HB_TEST_PASSWORD?: string };
type Receipt = { time: string; method: string; path: string; orderSuffix: string; fields: string[] };

export class TestReceipts {
  constructor(private ctx: DurableObjectState) {}
  async fetch(request: Request) {
    const storage = this.ctx.storage;
    if (request.method === "GET") {
      const latest = await storage.get<Receipt[]>("events") ?? [];
      return Response.json({ environment: "SIT", latest }, { headers: { "Cache-Control": "no-store" } });
    }
    const event = await request.json() as Receipt;
    await storage.transaction(async txn => {
      const previous = await txn.get<Receipt[]>("events") ?? [];
      await txn.put("events", [event, ...previous.slice(0, 29)]);
    });
    return Response.json({ success: true });
  }
}

export default {
  async fetch(request: Request, env: TestEnv) {
    if (!env.HB_TEST_PASSWORD || request.headers.get("Authorization") !==
        "Basic " + btoa("samas_sit:" + env.HB_TEST_PASSWORD)) {
      return new Response(null, { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Samas SIT"' } });
    }
    const store = env.RECEIPTS.get(env.RECEIPTS.idFromName("sit"));
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/") {
      return store.fetch("https://sit.local/") as unknown as Promise<Response>;
    }
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return new Response(null, { status: 405 });
    const raw = await request.text();
    let payload: Record<string, unknown>;
    try {
      payload = raw ? JSON.parse(raw) : {};
      if (!payload || typeof payload !== "object" || (!raw && path === "/")) throw Error();
    } catch { return new Response(null, { status: 400 }); }
    const item = Array.isArray(payload.items) ? payload.items[0] : null;
    const event: Receipt = {
      time: new Date().toISOString(), method: request.method,
      path: path.replace(/[\da-f-]{6,}/gi, ":id").slice(0, 160),
      orderSuffix: String(payload.orderNumber ?? payload.OrderNumber ?? item?.orderNumber ?? "").slice(-4),
      fields: Object.keys(payload).slice(0, 25).map(k => k.slice(0, 40)),
    };
    return store.fetch("https://sit.local/", { method: "POST", body: JSON.stringify(event) }) as unknown as Promise<Response>;
  },
};
