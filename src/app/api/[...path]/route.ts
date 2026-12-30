import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

async function forwardToInventoryApi(request: NextRequest, context: RouteContext) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!verifySessionToken(token)) {
    return NextResponse.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  }

  const baseUrl =
    process.env.CLOUDFLARE_API_URL?.trim().replace(/\/+$/, "") ||
    (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8787" : "");
  if (!baseUrl) {
    return NextResponse.json({ error: "Cloudflare API adresi yapılandırılmamış." }, { status: 503 });
  }

  const { path } = await context.params;
  const pathname = path.map((segment) => encodeURIComponent(segment)).join("/");
  const upstreamUrl = new URL(`/api/${pathname}`, baseUrl);
  upstreamUrl.search = request.nextUrl.search;

  const headers = new Headers({ Authorization: `Bearer ${token}` });
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("Content-Type", contentType);

  const method = request.method;
  const hasBody = method !== "GET" && method !== "HEAD";
  try {
    const upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(pathname === "marketplaces/sync" || /^marketplaces\/(trendyol|hepsiburada)\/labels\//.test(pathname) ? 45_000 : 15_000),
    });
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    const upstreamContentType = upstream.headers.get("content-type");
    if (upstreamContentType) responseHeaders.set("Content-Type", upstreamContentType);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json({ error: "Cloudflare API’ye ulaşılamadı." }, { status: 502 });
  }
}

export const GET = forwardToInventoryApi;
export const POST = forwardToInventoryApi;
export const PUT = forwardToInventoryApi;
export const DELETE = forwardToInventoryApi;
