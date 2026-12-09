import type { D1Database } from "@cloudflare/workers-types";

interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS?: string;
  SESSION_SECRET?: string;
}

type ProductRow = {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  cost_price_cents: number | null;
  sale_price_cents: number | null;
  minimum_stock: number;
  notes: string;
  image_url: string | null;
  created_at: string;
  updated_at: string;
};

type ProductInput = {
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPriceCents: number | null;
  salePriceCents: number | null;
  minimumStock: number;
  notes: string;
  imageUrl: string | null;
};

const columns = `
  id, sku, name, category, unit, cost_price_cents, sale_price_cents,
  minimum_stock, notes, image_url, created_at, updated_at
`;
const SESSION_DURATION_SECONDS = 10 * 365 * 24 * 60 * 60;
const SCANNER_PAIRING_DURATION_MS = 10 * 60 * 1000;

type SessionClaims = {
  username: string;
  issuedAt: number;
  expiresAt: number;
};

function json(data: unknown, status = 200, origin?: string) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "86400");
  }

  return new Response(JSON.stringify(data), { status, headers });
}

function toProduct(row: ProductRow) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    unit: row.unit,
    costPriceCents: row.cost_price_cents,
    salePriceCents: row.sale_price_cents,
    minimumStock: row.minimum_stock,
    notes: row.notes,
    imageUrl: row.image_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function base64UrlToBytes(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function getValidSession(token: string | null, secret: string | undefined): Promise<SessionClaims | null> {
  if (!token || !secret) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlToBytes(signature),
      new TextEncoder().encode(payload),
    );
    if (!valid) return null;

    const claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as {
      username?: unknown;
      issuedAt?: unknown;
      expiresAt?: unknown;
    };
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof claims.username === "string" &&
      claims.username.length > 0 &&
      typeof claims.issuedAt === "number" &&
      Number.isInteger(claims.issuedAt) &&
      typeof claims.expiresAt === "number" &&
      Number.isInteger(claims.expiresAt) &&
      claims.issuedAt <= now + 60 &&
      claims.expiresAt > now &&
      claims.expiresAt - claims.issuedAt <= SESSION_DURATION_SECONDS
    ) {
      return {
        username: claims.username,
        issuedAt: claims.issuedAt,
        expiresAt: claims.expiresAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function randomBase64Url(byteLength: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeScannerCode(value: string) {
  return value.trim().replace(/^\*|\*$/g, "").toUpperCase().replace(/^(IN|OUT)\*/, "$1-");
}

function barcodeValue(prefix: "IN" | "OUT", sku: string) {
  const turkishToAscii: Record<string, string> = { Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
  const asciiSku = sku.trim().toLocaleUpperCase("tr-TR").replace(/[ÇĞİÖŞÜ]/g, (character) => turkishToAscii[character]).replace(/[^0-9A-Z. $/+%-]/g, "-");
  return `${prefix}-${asciiSku}`;
}

async function getScannerDevice(token: string | null, db: D1Database) {
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  return db.prepare("SELECT id FROM scanner_devices WHERE token_hash = ? AND revoked_at IS NULL")
    .bind(tokenHash)
    .first<{ id: string }>();
}

function validateInput(value: unknown): ProductInput | string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "Geçerli bir ürün bilgisi gönderin.";
  }

  const input = value as Record<string, unknown>;
  const sku = typeof input.sku === "string" ? input.sku.trim().toLocaleUpperCase("tr-TR") : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim() : "";
  const unit = typeof input.unit === "string" ? input.unit.trim() : "";
  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  const imageUrl = input.imageUrl === undefined ? null : input.imageUrl;
  const costPriceCents = input.costPriceCents;
  const salePriceCents = input.salePriceCents;
  const minimumStock = input.minimumStock;

  if (!sku || sku.length > 64) return "Stok kodu 1–64 karakter olmalıdır.";
  if (!name || name.length > 120) return "Ürün adı 1–120 karakter olmalıdır.";
  if (category.length > 80) return "Kategori en fazla 80 karakter olabilir.";
  if (!unit || unit.length > 24) return "Birim 1–24 karakter olmalıdır.";
  if (notes.length > 1000) return "Açıklama en fazla 1000 karakter olabilir.";
  if (imageUrl !== null && (typeof imageUrl !== "string" || imageUrl.length > 560 || !/^https:\/\/raw\.githubusercontent\.com\/samas-inc\/SAMAS-ERP\/main\/public\/product-images\/[0-9a-f-]{36}\.webp(?:\?v=[0-9a-f]{40})?$/i.test(imageUrl))) {
    return "Ürün görseli adresi geçersiz.";
  }
  for (const [label, amount] of [
    ["Alış fiyatı", costPriceCents],
    ["Satış fiyatı", salePriceCents],
  ] as const) {
    if (amount !== null && (!Number.isSafeInteger(amount) || (amount as number) < 0)) {
      return `${label} geçerli, sıfır veya daha büyük bir tutar olmalıdır.`;
    }
  }
  if (
    typeof minimumStock !== "number" ||
    !Number.isFinite(minimumStock) ||
    minimumStock < 0 ||
    minimumStock > 1_000_000_000
  ) {
    return "Minimum stok değeri sıfır veya daha büyük, geçerli bir sayı olmalıdır.";
  }

  return {
    sku,
    name,
    category,
    unit,
    costPriceCents: costPriceCents as number | null,
    salePriceCents: salePriceCents as number | null,
    minimumStock,
    notes,
    imageUrl: imageUrl as string | null,
  };
}

async function parseInput(request: Request) {
  try {
    return validateInput(await request.json());
  } catch {
    return "İstek gövdesi geçerli JSON olmalıdır.";
  }
}

async function handleRequest(request: Request, env: Env, origin?: string, session?: SessionClaims | null, scannerDeviceId?: string | null) {
  const url = new URL(request.url);
  const method = request.method;

  if (url.pathname === "/health" && method === "GET") {
    return json({ status: "ok" }, 200, origin);
  }

  if (url.pathname === "/api/products" && method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT ${columns} FROM products WHERE is_active = 1 ORDER BY created_at DESC`,
    ).all<ProductRow>();
    return json({ products: results.map(toProduct) }, 200, origin);
  }

  if (url.pathname === "/api/inventory" && method === "GET") {
    const [categoryRows, movementRows] = await Promise.all([
      env.DB.prepare("SELECT name FROM categories ORDER BY name COLLATE NOCASE").all<{ name: string }>(),
      env.DB.prepare("SELECT id, product_id, type, quantity, occurred_at, note FROM stock_movements ORDER BY occurred_at DESC").all<{ id: string; product_id: string; type: "in" | "out"; quantity: number; occurred_at: string; note: string }>(),
    ]);
    return json({ categories: categoryRows.results.map((row) => row.name), movements: movementRows.results.map((row) => ({ id: row.id, productId: row.product_id, type: row.type, quantity: row.quantity, occurredAt: row.occurred_at, note: row.note })) }, 200, origin);
  }

  if (url.pathname === "/api/scanner-pairings" && method === "POST") {
    if (!session) return json({ error: "Oturum açmanız gerekiyor." }, 401, origin);
    const now = new Date();
    const code = randomBase64Url(24);
    const expiresAt = new Date(now.getTime() + SCANNER_PAIRING_DURATION_MS).toISOString();
    await env.DB.prepare("DELETE FROM scanner_pairings WHERE expires_at <= ? OR used_at IS NOT NULL").bind(now.toISOString()).run();
    await env.DB.prepare("INSERT INTO scanner_pairings (code_hash, created_by, expires_at) VALUES (?, ?, ?)")
      .bind(await sha256Hex(code), session.username, expiresAt)
      .run();
    return json({ code, apiUrl: url.origin, expiresAt }, 201, origin);
  }

  if (url.pathname === "/api/scanner-pairings/claim" && method === "POST") {
    const body = await request.json().catch(() => null) as { code?: unknown; name?: unknown } | null;
    const code = typeof body?.code === "string" ? body.code.trim() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (code.length < 24 || code.length > 128 || !name || name.length > 80) {
      return json({ error: "Eşleştirme kodu veya cihaz adı geçersiz." }, 400, origin);
    }
    const codeHash = await sha256Hex(code);
    const now = new Date().toISOString();
    const pairing = await env.DB.prepare("SELECT created_by FROM scanner_pairings WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?")
      .bind(codeHash, now)
      .first<{ created_by: string }>();
    if (!pairing) return json({ error: "Eşleştirme kodu geçersiz veya süresi dolmuş." }, 401, origin);
    const consumed = await env.DB.prepare("UPDATE scanner_pairings SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?")
      .bind(now, codeHash, now)
      .run();
    if (consumed.meta.changes !== 1) return json({ error: "Eşleştirme kodu geçersiz veya daha önce kullanılmış." }, 409, origin);

    const deviceId = crypto.randomUUID();
    const token = randomBase64Url(32);
    await env.DB.prepare("INSERT INTO scanner_devices (id, name, token_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(deviceId, name, await sha256Hex(token), pairing.created_by, now)
      .run();
    return json({ deviceId, token }, 201, origin);
  }

  if (url.pathname === "/api/scanner-devices" && method === "GET") {
    if (!session) return json({ error: "Oturum açmanız gerekiyor." }, 401, origin);
    const { results } = await env.DB.prepare("SELECT id, name, created_at, last_used_at FROM scanner_devices WHERE created_by = ? AND revoked_at IS NULL ORDER BY created_at DESC")
      .bind(session.username)
      .all<{ id: string; name: string; created_at: string; last_used_at: string | null }>();
    return json({ devices: results.map((device) => ({ id: device.id, name: device.name, createdAt: device.created_at, lastUsedAt: device.last_used_at })) }, 200, origin);
  }

  const scannerDeviceMatch = url.pathname.match(/^\/api\/scanner-devices\/([0-9a-f-]{36})$/i);
  if (scannerDeviceMatch && method === "DELETE") {
    if (!session) return json({ error: "Oturum açmanız gerekiyor." }, 401, origin);
    const result = await env.DB.prepare("UPDATE scanner_devices SET revoked_at = ? WHERE id = ? AND created_by = ? AND revoked_at IS NULL")
      .bind(new Date().toISOString(), scannerDeviceMatch[1], session.username)
      .run();
    if (!result.meta.changes) return json({ error: "Okuyucu bulunamadı veya zaten iptal edilmiş." }, 404, origin);
    return json({ revoked: true }, 200, origin);
  }

  if (url.pathname === "/api/scanner-scans" && method === "POST") {
    if (!scannerDeviceId) return json({ error: "Okuyucu yetkilendirilmedi." }, 401, origin);
    const body = await request.json().catch(() => null) as { id?: unknown; code?: unknown } | null;
    const id = typeof body?.id === "string" ? body.id : "";
    const code = typeof body?.code === "string" ? normalizeScannerCode(body.code) : "";
    if (!/^[0-9a-f-]{36}$/i.test(id) || code.length > 128) {
      return json({ error: "Barkod okutma verisi geçersiz." }, 400, origin);
    }
    const prefix = code.startsWith("IN-") ? "IN" : code.startsWith("OUT-") ? "OUT" : null;
    if (!prefix) return json({ error: "Barkod giriş veya çıkış biçiminde değil." }, 400, origin);
    const { results } = await env.DB.prepare("SELECT id, sku FROM products WHERE is_active = 1")
      .all<{ id: string; sku: string }>();
    const product = results.find((candidate) => barcodeValue(prefix, candidate.sku) === code);
    if (!product) return json({ error: `Barkodla eşleşen ürün bulunamadı: ${code}` }, 404, origin);

    const now = new Date().toISOString();
    const inserted = await env.DB.prepare("INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)")
      .bind(id, product.id, prefix === "IN" ? "in" : "out", now, "Barkod okutma", now, now)
      .run();
    await env.DB.prepare("UPDATE scanner_devices SET last_used_at = ? WHERE id = ? AND revoked_at IS NULL")
      .bind(now, scannerDeviceId)
      .run();
    return json({ recorded: inserted.meta.changes === 1 }, inserted.meta.changes === 1 ? 201 : 200, origin);
  }

  if (url.pathname === "/api/categories" && method === "POST") {
    const input = await request.json().catch(() => null) as { name?: unknown } | null;
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 80) return json({ error: "Kategori adı 1–80 karakter olmalıdır." }, 400, origin);
    const nameKey = name.toLocaleLowerCase("tr-TR");
    try { await env.DB.prepare("INSERT INTO categories (id, name, name_key, created_at) VALUES (?, ?, ?, ?)").bind(crypto.randomUUID(), name, nameKey, new Date().toISOString()).run(); }
    catch (error) { if (error instanceof Error && error.message.toLowerCase().includes("unique")) return json({ error: "Bu kategori zaten mevcut." }, 409, origin); throw error; }
    return json({ created: true }, 201, origin);
  }

  if ((url.pathname === "/api/stock-movements" || url.pathname === "/api/inventory/import-local") && method === "POST") {
    const body = await request.json().catch(() => null) as { movements?: unknown; categories?: unknown } | null;
    const rawMovements = Array.isArray(body?.movements) ? body.movements : [];
    const rawCategories = Array.isArray(body?.categories) ? body.categories : [];
    if (rawMovements.length > 5000 || rawCategories.length > 500) return json({ error: "Tek seferde çok fazla kayıt gönderildi." }, 413, origin);
    const movements = rawMovements.filter((v): v is { id: string; productId: string; type: "in" | "out"; quantity: number; occurredAt: string; note: string } => {
      if (!v || typeof v !== "object") return false;
      const m = v as Record<string, unknown>;
      return typeof m.id === "string" && /^[0-9a-f-]{36}$/i.test(m.id) && typeof m.productId === "string" && /^[0-9a-f-]{36}$/i.test(m.productId) && (m.type === "in" || m.type === "out") && typeof m.quantity === "number" && Number.isFinite(m.quantity) && m.quantity > 0 && typeof m.occurredAt === "string" && Number.isFinite(Date.parse(m.occurredAt)) && typeof m.note === "string" && m.note.length <= 240;
    });
    if (movements.length !== rawMovements.length) return json({ error: "Stok hareketlerinden biri geçersiz." }, 400, origin);
    const categories = rawCategories.filter((v): v is string => typeof v === "string" && v.trim().length > 0 && v.trim().length <= 80).map((name) => name.trim());
    if (categories.length !== rawCategories.length) return json({ error: "Kategori kayıtlarından biri geçersiz." }, 400, origin);
    const now = new Date().toISOString();
    const statements = [
      ...categories.map((name) => env.DB.prepare("INSERT OR IGNORE INTO categories (id, name, name_key, created_at) VALUES (?, ?, ?, ?)").bind(crypto.randomUUID(), name, name.toLocaleLowerCase("tr-TR"), now)),
      ...movements.map((m) => env.DB.prepare("INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at) SELECT ?, id, ?, ?, ?, ?, ?, ? FROM products WHERE id = ?").bind(m.id, m.type, m.quantity, m.occurredAt, m.note, now, now, m.productId)),
    ];
    if (statements.length) await env.DB.batch(statements);
    return json({ imported: true }, 201, origin);
  }

  const movementMatch = url.pathname.match(/^\/api\/stock-movements\/([0-9a-f-]{36})$/i);
  if (movementMatch && method === "DELETE") {
    const result = await env.DB.prepare("DELETE FROM stock_movements WHERE id = ?").bind(movementMatch[1]).run();
    if (!result.meta.changes) return json({ error: "Stok hareketi bulunamadı." }, 404, origin);
    return json({ deleted: true }, 200, origin);
  }

  if (movementMatch && method === "PUT") {
    const m = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!m || typeof m.productId !== "string" || !/^[0-9a-f-]{36}$/i.test(m.productId) || (m.type !== "in" && m.type !== "out") || typeof m.quantity !== "number" || !Number.isFinite(m.quantity) || m.quantity <= 0 || typeof m.occurredAt !== "string" || !Number.isFinite(Date.parse(m.occurredAt)) || typeof m.note !== "string" || m.note.length > 240) return json({ error: "Stok hareketi bilgileri geçersiz." }, 400, origin);
    const result = await env.DB.prepare("UPDATE stock_movements SET product_id = ?, type = ?, quantity = ?, occurred_at = ?, note = ?, updated_at = ? WHERE id = ?").bind(m.productId, m.type, m.quantity, m.occurredAt, m.note, new Date().toISOString(), movementMatch[1]).run();
    if (!result.meta.changes) return json({ error: "Stok hareketi bulunamadı." }, 404, origin);
    return json({ updated: true }, 200, origin);
  }

  if (url.pathname === "/api/products" && method === "POST") {
    const input = await parseInput(request);
    if (typeof input === "string") return json({ error: input }, 400, origin);

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await env.DB.prepare(
        `INSERT INTO products
         (id, sku, name, category, unit, cost_price_cents, sale_price_cents, minimum_stock, notes, image_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(id, input.sku, input.name, input.category, input.unit, input.costPriceCents, input.salePriceCents, input.minimumStock, input.notes, input.imageUrl, now, now)
        .run();
    } catch (error) {
      if (error instanceof Error && error.message.toLowerCase().includes("unique")) {
        return json({ error: "Bu stok kodu zaten kullanılıyor." }, 409, origin);
      }
      throw error;
    }

    const product = await env.DB.prepare(`SELECT ${columns} FROM products WHERE id = ?`)
      .bind(id)
      .first<ProductRow>();
    if (!product) throw new Error("Created product could not be read back.");
    return json({ product: toProduct(product) }, 201, origin);
  }

  const productMatch = url.pathname.match(/^\/api\/products\/([0-9a-f-]{36})$/i);
  if (productMatch && method === "PUT") {
    const input = await parseInput(request);
    if (typeof input === "string") return json({ error: input }, 400, origin);

    try {
      const result = await env.DB.prepare(
        `UPDATE products SET sku = ?, name = ?, category = ?, unit = ?, cost_price_cents = ?,
         sale_price_cents = ?, minimum_stock = ?, notes = ?, image_url = ?, updated_at = ? WHERE id = ? AND is_active = 1`,
      )
        .bind(input.sku, input.name, input.category, input.unit, input.costPriceCents, input.salePriceCents, input.minimumStock, input.notes, input.imageUrl, new Date().toISOString(), productMatch[1])
        .run();
      if (!result.meta.changes) return json({ error: "Ürün bulunamadı." }, 404, origin);
    } catch (error) {
      if (error instanceof Error && error.message.toLowerCase().includes("unique")) {
        return json({ error: "Bu stok kodu zaten kullanılıyor." }, 409, origin);
      }
      throw error;
    }

    const product = await env.DB.prepare(`SELECT ${columns} FROM products WHERE id = ?`)
      .bind(productMatch[1])
      .first<ProductRow>();
    if (!product) throw new Error("Updated product could not be read back.");
    return json({ product: toProduct(product) }, 200, origin);
  }

  if (productMatch && method === "DELETE") {
    const result = await env.DB.prepare(
      "UPDATE products SET is_active = 0, updated_at = ? WHERE id = ? AND is_active = 1",
    )
      .bind(new Date().toISOString(), productMatch[1])
      .run();
    if (!result.meta.changes) return json({ error: "Ürün bulunamadı." }, 404, origin);
    return json({ archived: true }, 200, origin);
  }

  return json({ error: "İstenen adres bulunamadı." }, 404, origin);
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const allowedOrigins = (env.ALLOWED_ORIGINS ?? "http://localhost:3000")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const requestOrigin = request.headers.get("Origin");
    if (requestOrigin && !allowedOrigins.includes(requestOrigin)) {
      return json({ error: "Bu kaynaktan API erişimine izin verilmiyor." }, 403);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: requestOrigin
          ? {
              "Access-Control-Allow-Origin": requestOrigin,
              "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
              "Access-Control-Allow-Headers": "Content-Type, Authorization",
              "Access-Control-Max-Age": "86400",
              Vary: "Origin",
            }
          : {},
      });
    }

    let session: SessionClaims | null = null;
    let scannerDeviceId: string | null = null;
    const isScannerPairingClaim = pathname === "/api/scanner-pairings/claim" && request.method === "POST";
    const isScannerScan = pathname === "/api/scanner-scans" && request.method === "POST";
    if (pathname.startsWith("/api/")) {
      if (!env.SESSION_SECRET) {
        return json({ error: "API oturum anahtarı yapılandırılmamış." }, 503);
      }
      if (isScannerPairingClaim) {
        // Pairing codes are single-use, short-lived, and generated only by an authenticated session.
      } else if (isScannerScan) {
        const authorization = request.headers.get("Authorization");
        const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null;
        const device = await getScannerDevice(token, env.DB);
        if (!device) return json({ error: "Okuyucu yetkisi geçersiz veya iptal edilmiş." }, 401);
        scannerDeviceId = device.id;
      } else {
      const authorization = request.headers.get("Authorization");
      const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null;
        session = await getValidSession(token, env.SESSION_SECRET);
        if (!session) return json({ error: "Oturum doğrulanamadı." }, 401);
      }
    }

    try {
      return await handleRequest(request, env, requestOrigin ?? undefined, session, scannerDeviceId);
    } catch (error) {
      console.error("Inventory API request failed", error);
      return json({ error: "Sunucu hatası. Lütfen daha sonra tekrar deneyin." }, 500, requestOrigin ?? undefined);
    }
  },
};

export default worker;
