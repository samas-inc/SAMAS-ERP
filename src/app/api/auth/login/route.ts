import { NextRequest, NextResponse } from "next/server";
import {
  createSessionToken,
  credentialsAreConfigured,
  isSameOriginRequest,
  SESSION_COOKIE_NAME,
  SESSION_DURATION_SECONDS,
  verifyPanelCredentials,
} from "@/lib/auth";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "İstek kaynağı geçersiz." }, { status: 403 });
  }
  if (!credentialsAreConfigured()) {
    return NextResponse.json(
      { error: "Giriş ayarları henüz tamamlanmadı." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Giriş bilgileri okunamadı." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "Kullanıcı adı ve şifre gerekli." }, { status: 400 });
  }

  const { username, password } = body as Record<string, unknown>;
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    username.length > 100 ||
    password.length > 256
  ) {
    return NextResponse.json({ error: "Kullanıcı adı veya şifre hatalı." }, { status: 401 });
  }
  if (!verifyPanelCredentials(username, password)) {
    return NextResponse.json({ error: "Kullanıcı adı veya şifre hatalı." }, { status: 401 });
  }

  const configuredUsername = process.env.PANEL_USERNAME!.trim();
  const token = createSessionToken(configuredUsername);
  const response = NextResponse.json({ user: { username: configuredUsername } });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: new URL(request.url).protocol === "https:",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
