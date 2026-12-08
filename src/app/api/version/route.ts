import { connection } from "next/server";

export async function GET() {
  await connection();
  return Response.json(
    { version: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_DEPLOYMENT_ID ?? "development" },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
