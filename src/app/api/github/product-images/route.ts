import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

const GITHUB_API = "https://api.github.com";
const GITHUB_OWNER = process.env.GITHUB_REPOSITORY_OWNER ?? "samas-inc";
const GITHUB_REPOSITORY = process.env.GITHUB_REPOSITORY_NAME ?? "SAMAS-ERP";
const GITHUB_BRANCH = process.env.GITHUB_REPOSITORY_BRANCH ?? "main";
const MAX_IMAGE_BYTES = 1_000_000;

export async function POST(request: NextRequest) {
  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!verifySessionToken(sessionToken)) {
    return NextResponse.json({ error: "Oturum açmanız gerekiyor." }, { status: 401 });
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "İstek kaynağı geçersiz." }, { status: 403 });
  }

  const githubToken = process.env.GITHUB_CONTENTS_TOKEN;
  if (!githubToken) {
    return NextResponse.json(
      { error: "GitHub görsel kaydı henüz yapılandırılmadı. GITHUB_CONTENTS_TOKEN gerekli." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Görsel verisi okunamadı." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "Geçerli bir görsel verisi gönderin." }, { status: 400 });
  }

  const { productId, imageData } = body as Record<string, unknown>;
  if (typeof productId !== "string" || !/^[0-9a-f-]{36}$/i.test(productId)) {
    return NextResponse.json({ error: "Ürün kimliği geçersiz." }, { status: 400 });
  }
  if (typeof imageData !== "string" || !imageData.startsWith("data:image/webp;base64,")) {
    return NextResponse.json({ error: "Ürün görseli WebP biçiminde olmalıdır." }, { status: 400 });
  }

  const encodedImage = imageData.slice("data:image/webp;base64,".length);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encodedImage) || encodedImage.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) {
    return NextResponse.json({ error: "Görsel en fazla 1 MB olabilir." }, { status: 413 });
  }

  const path = `public/product-images/${productId}.webp`;
  const contentsUrl = `${GITHUB_API}/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPOSITORY)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${githubToken}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
    "User-Agent": "Samas-ERP-Product-Images",
  };

  try {
    const existingFile = await fetch(`${contentsUrl}?ref=${encodeURIComponent(GITHUB_BRANCH)}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    let sha: string | undefined;
    if (existingFile.ok) {
      const existing = await existingFile.json() as { sha?: unknown };
      if (typeof existing.sha !== "string") {
        return NextResponse.json({ error: "GitHub dosyası güncellenemedi." }, { status: 502 });
      }
      sha = existing.sha;
    } else if (existingFile.status !== 404) {
      return NextResponse.json({ error: "GitHub deposuna erişilemedi." }, { status: 502 });
    }

    const uploaded = await fetch(contentsUrl, {
      method: "PUT",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        message: `Save product image ${productId}`,
        content: encodedImage,
        branch: GITHUB_BRANCH,
        ...(sha ? { sha } : {}),
      }),
    });
    if (!uploaded.ok) {
      return NextResponse.json({ error: "Görsel GitHub deposuna kaydedilemedi." }, { status: 502 });
    }

    const uploadResult = await uploaded.json() as { commit?: { sha?: unknown } };
    const commitSha = typeof uploadResult.commit?.sha === "string" ? uploadResult.commit.sha : "";
    const imageUrl = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPOSITORY}/${GITHUB_BRANCH}/${path}${commitSha ? `?v=${commitSha}` : ""}`;
    return NextResponse.json({ imageUrl }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "GitHub’a bağlantı kurulamadı." }, { status: 502 });
  }
}
