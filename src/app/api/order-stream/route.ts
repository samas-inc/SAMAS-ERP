import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { isSameOriginRequest, SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || !isSameOriginRequest(request) || !verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value)) {
    return new Response(null, { status: 401 });
  }
  const secret = process.env.NODE_ENV === "development" ? process.env.ORDER_STREAM_SECRET : process.env.SESSION_SECRET;
  if (!secret) return new Response(null, { status: 503 });
  const expiry = Date.now() + 60000;
  const signature = createHmac("sha256", secret).update(`orders:${origin}:${expiry}`).digest("hex");
  return Response.json({ ticket: `orders.${expiry}.${signature}` }, { headers: { "Cache-Control": "no-store" } });
}
