import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: "Oturum açılmamış." }, { status: 401 });

  const response = NextResponse.json({ user: { username: session.username } });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
