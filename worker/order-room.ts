import type { DurableObjectNamespace, DurableObjectState, WebSocket as WorkerSocket } from "@cloudflare/workers-types";

declare const WebSocketPair: typeof import("@cloudflare/workers-types").WebSocketPair;

export interface StreamEnv {
  ORDER_ROOM: DurableObjectNamespace;
  ORDER_STREAM_SECRET?: string;
  SESSION_SECRET?: string;
}

export class OrderRoom {
  constructor(private ctx: DurableObjectState) {}

  async fetch(request: Request) {
    if (request.method === "POST") {
      const message = await request.text();
      for (const socket of this.ctx.getWebSockets()) {
        try { socket.send(message); } catch { socket.close(1011); }
      }
      return new Response(null, { status: 204 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client,
      headers: { "Sec-WebSocket-Protocol": request.headers.get("Sec-WebSocket-Protocol")! } } as ResponseInit);
  }

  webSocketMessage(socket: WorkerSocket) { socket.close(1008, "Read only"); }
  webSocketClose(socket: WorkerSocket, code: number) { socket.close(code); }
}

function room(env: StreamEnv) {
  return env.ORDER_ROOM.get(env.ORDER_ROOM.idFromName("orders"));
}

export async function announce(env: StreamEnv, name: string) {
  try {
    await room(env).fetch("https://orders.local/notify", { method: "POST", body: name });
  } catch { console.error("Order notification failed"); }
}

export async function connectOrders(request: Request, env: StreamEnv) {
  const origin = request.headers.get("Origin");
  const ticket = request.headers.get("Sec-WebSocket-Protocol") ?? "";
  const match = /^orders\.(\d{13})\.([a-f0-9]{64})$/.exec(ticket);
  const secret = origin && /^http:\/\/(localhost|127\.0\.0\.1):3000$/.test(origin)
    ? env.ORDER_STREAM_SECRET : env.SESSION_SECRET;
  if (!origin || !secret || !match || Number(match[1]) < Date.now() || Number(match[1]) > Date.now() + 90000 ||
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response(null, { status: 403 });
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", bytes.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signature = Uint8Array.from(match[2].match(/../g)!, pair => parseInt(pair, 16));
  if (!await crypto.subtle.verify("HMAC", key, signature, bytes.encode(`orders:${origin}:${match[1]}`))) {
    return new Response(null, { status: 403 });
  }
  return room(env).fetch("https://orders.local/connect", { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": ticket } }) as unknown as Promise<Response>;
}
