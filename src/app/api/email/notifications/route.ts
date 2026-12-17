import { NextRequest, NextResponse } from "next/server";
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import sanitizeHtml from "sanitize-html";
import { isSameOriginRequest, SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

type MailSummary = { uid: number; subject: string; from: string; date: string; unread: boolean; answered: boolean };
type MailImage = { name: string; url: string };
type SentReply = { uid: number; from: string; to: string; date: string; body: string; html: string };

function sentMailboxName(mailbox: { path: string; name: string; specialUse?: string }) {
  if (mailbox.specialUse?.toLowerCase() === "\\sent") return true;
  return /^(sent|sent items|sent messages|gönderilen|gönderilmiş)$/i.test(mailbox.name) || /(^|[./ ])(sent|gönderilen)([./ ]|$)/i.test(mailbox.path);
}

async function loadSentReplies(messageId: string | undefined): Promise<SentReply[]> {
  if (!messageId) return [];
  const { EMAIL_IMAP_HOST, EMAIL_IMAP_USER, EMAIL_IMAP_PASSWORD } = process.env;
  if (!EMAIL_IMAP_HOST || !EMAIL_IMAP_USER || !EMAIL_IMAP_PASSWORD) return [];
  const client = new ImapFlow({
    host: EMAIL_IMAP_HOST,
    port: Number(process.env.EMAIL_IMAP_PORT || 993),
    secure: true,
    auth: { user: EMAIL_IMAP_USER, pass: EMAIL_IMAP_PASSWORD },
    logger: false,
  });
  try {
    await client.connect();
    const folders = await client.list();
    const sentFolder = folders.find(sentMailboxName);
    if (!sentFolder) return [];
    const lock = await client.getMailboxLock(sentFolder.path, { readOnly: true });
    try {
      const found = await client.search({
        or: [
          { header: { "in-reply-to": messageId } },
          { header: { references: messageId } },
        ],
      }, { uid: true });
      if (!Array.isArray(found) || found.length === 0) return [];
      const replies: SentReply[] = [];
      const range = found.slice(-30).sort((a, b) => a - b).join(",");
      for await (const message of client.fetch(range, { uid: true, internalDate: true, source: true }, { uid: true })) {
        if (!message.source) continue;
        const parsed = await simpleParser(message.source, { keepCidLinks: true });
        const safe = safeEmailContent(parsed);
        replies.push({
          uid: message.uid,
          from: parsed.from?.text || EMAIL_IMAP_USER,
          to: (Array.isArray(parsed.to) ? parsed.to.map((address) => address.text).join(", ") : parsed.to?.text) || "",
          date: new Date(message.internalDate || parsed.date || Date.now()).toISOString(),
          body: (parsed.text || "").slice(0, 30_000),
          html: safe.html,
        });
      }
      return replies.sort((a, b) => a.date.localeCompare(b.date));
    } finally {
      lock.release();
    }
  } catch (error) {
    console.error("Sent mail thread lookup failed", error instanceof Error ? (error as NodeJS.ErrnoException).code || error.name : "unknown error");
    return [];
  } finally {
    if (client.usable) await client.logout().catch(() => undefined);
  }
}

function cleanEmailHtml(value: string) {
  return sanitizeHtml(value, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, "img", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "h1", "h2", "h3", "h4", "hr"],
    allowedAttributes: {
      a: ["href", "name", "target", "title"],
      img: ["src", "alt", "title", "width", "height"],
      td: ["colspan", "rowspan", "width", "align"],
      th: ["colspan", "rowspan", "width", "align"],
      table: ["width", "border", "cellpadding", "cellspacing", "align"],
      "*": ["align", "dir", "lang"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: { a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }, true) },
  });
}

function htmlEscape(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

function plainTextEmailHtml(value: string) {
  return value.slice(0, 50_000).split(/\r?\n/).map((line) => {
    const imageUrl = line.trim();
    if (/^https?:\/\/\S+\.(?:png|jpe?g|gif|webp|avif|bmp)(?:[?#]\S*)?$/i.test(imageUrl)) {
      return `<p><img src="${htmlEscape(imageUrl)}" alt="E-postadaki görsel" style="max-width:100%;height:auto"></p>`;
    }
    return `<p>${htmlEscape(line) || "&nbsp;"}</p>`;
  }).join("");
}

function safeEmailContent(parsed: ParsedMail) {
  const images: MailImage[] = [];
  const cidImages: { placeholder: string; dataUrl: string }[] = [];
  let source = typeof parsed.html === "string" ? parsed.html.slice(0, 200_000) : plainTextEmailHtml(parsed.text || "E-posta metni gösterilemiyor.");
  let totalImageBytes = 0;
  for (const attachment of parsed.attachments) {
    const contentType = attachment.contentType.toLowerCase();
    const safeRaster = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/bmp"].includes(contentType);
    if (!safeRaster || attachment.content.length > 3_000_000 || totalImageBytes + attachment.content.length > 6_000_000 || images.length >= 8) continue;
    totalImageBytes += attachment.content.length;
    const dataUrl = `data:${contentType};base64,${attachment.content.toString("base64")}`;
    if (attachment.cid) {
      const placeholder = `https://mail-inline.invalid/${randomUUID()}`;
      const escapedCid = attachment.cid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      source = source.replace(new RegExp(`cid:${escapedCid}`, "gi"), placeholder);
      cidImages.push({ placeholder, dataUrl });
    } else if (!attachment.related || attachment.contentDisposition === "attachment") {
      images.push({ name: attachment.filename || "E-posta görseli", url: dataUrl });
    }
  }
  let html = cleanEmailHtml(source);
  for (const image of cidImages) html = html.replaceAll(image.placeholder, image.dataUrl);
  return { html, images };
}

export async function GET(request: NextRequest) {
  if (!verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "Oturum aÃ§manÄ±z gerekiyor." }, { status: 401 });
  }

  const { EMAIL_IMAP_HOST, EMAIL_IMAP_USER, EMAIL_IMAP_PASSWORD } = process.env;
  if (!EMAIL_IMAP_HOST || !EMAIL_IMAP_USER || !EMAIL_IMAP_PASSWORD) {
    return NextResponse.json({ error: "E-posta hesabÄ± sunucuya yapÄ±landÄ±rÄ±lmamÄ±ÅŸ." }, { status: 503 });
  }

  const requestedUid = Number(request.nextUrl.searchParams.get("uid"));
  const offset = Math.max(0, Math.min(100_000, Number(request.nextUrl.searchParams.get("offset")) || 0));
  const client = new ImapFlow({
    host: EMAIL_IMAP_HOST,
    port: Number(process.env.EMAIL_IMAP_PORT || 993),
    secure: true,
    auth: { user: EMAIL_IMAP_USER, pass: EMAIL_IMAP_PASSWORD },
    logger: false,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const mailbox = client.mailbox;
      const exists = mailbox ? mailbox.exists : 0;
      if (requestedUid > 0) {
        const message = await client.fetchOne(String(requestedUid), { uid: true, envelope: true, internalDate: true, source: true, flags: true }, { uid: true });
        if (!message || !message.source) return NextResponse.json({ error: "E-posta bulunamadÄ±." }, { status: 404 });
        await client.messageFlagsAdd(String(requestedUid), ["\\Seen"], { uid: true });
        const parsed = await simpleParser(message.source, { keepCidLinks: true });
        const safeContent = safeEmailContent(parsed);
        const replies = await loadSentReplies(parsed.messageId);
        const from = parsed.from?.text || "Bilinmeyen gÃ¶nderen";
        const date = new Date(message.internalDate || parsed.date || Date.now()).toISOString();
        return NextResponse.json({
          message: {
            uid: message.uid,
            subject: parsed.subject || "(Konu yok)",
            from,
            to: (Array.isArray(parsed.to) ? parsed.to.map((address) => address.text).join(", ") : parsed.to?.text) || EMAIL_IMAP_USER,
            date,
            unread: false,
            answered: Boolean(message.flags?.has("\\Answered")),
            replies,
            body: (parsed.text || "E-posta metni gÃ¶sterilemiyor.").slice(0, 50_000),
            html: safeContent.html,
            images: safeContent.images,
            imageNotice: safeContent.images.length > 0 || parsed.attachments.some((attachment) => attachment.contentType.startsWith("image/")) || (typeof parsed.html === "string" && /<img\b/i.test(parsed.html)) || (typeof parsed.text === "string" && /^https?:\/\/\S+\.(?:png|jpe?g|gif|webp|avif|bmp)(?:[?#]\S*)?$/im.test(parsed.text)),
          },
        }, { headers: { "Cache-Control": "no-store" } });
      }

      const pageSize = 20;
      const filterUnread = request.nextUrl.searchParams.get("unread") === "true";
      const filterUnanswered = request.nextUrl.searchParams.get("unanswered") === "true";
      const unreadUids = await client.search({ seen: false }, { uid: true });
      const answeredUids = await client.search({ answered: true }, { uid: true });
      if (!Array.isArray(unreadUids) || !Array.isArray(answeredUids)) throw new Error("IMAP status search failed");

      let filteredUids: number[] | null = null;
      if (filterUnread || filterUnanswered) {
        const query: { seen?: boolean; answered?: boolean } = {};
        if (filterUnread) query.seen = false;
        if (filterUnanswered) query.answered = false;
        const result = await client.search(query, { uid: true });
        if (!Array.isArray(result)) throw new Error("IMAP filtered search failed");
        filteredUids = result.sort((a, b) => b - a);
      }

      const listTotal = filteredUids?.length ?? exists;
      const selectedUids = filteredUids?.slice(offset, offset + pageSize);
      const end = Math.max(0, exists - offset);
      const start = Math.max(1, end - pageSize + 1);
      const messages: MailSummary[] = [];
      if (selectedUids ? selectedUids.length > 0 : end >= start) {
        const range = selectedUids ? [...selectedUids].sort((a, b) => a - b).join(",") : `${start}:${end}`;
        for await (const message of client.fetch(range, { uid: true, envelope: true, internalDate: true, flags: true }, { uid: Boolean(selectedUids) })) {
          const from = message.envelope?.from?.[0];
          messages.push({
            uid: message.uid,
            subject: message.envelope?.subject?.trim() || "(Konu yok)",
            from: from?.name?.trim() || from?.address || "Bilinmeyen gÃ¶nderen",
            date: new Date(message.internalDate || message.envelope?.date || Date.now()).toISOString(),
            unread: !message.flags?.has("\\Seen"),
            answered: Boolean(message.flags?.has("\\Answered")),
          });
        }
      }
      messages.sort((a, b) => b.uid - a.uid);
      const hasMore = filteredUids ? offset + pageSize < listTotal : start > 1;
      return NextResponse.json({
        messages,
        total: listTotal,
        mailboxTotal: exists,
        unreadTotal: unreadUids.length,
        answeredTotal: answeredUids.length,
        offset,
        hasMore,
        filters: { unread: filterUnread, unanswered: filterUnanswered },
      }, { headers: { "Cache-Control": "no-store" } });
    } finally {
      lock.release();
    }
  } catch (error) {
    console.error("IMAP mailbox check failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Gelen e-postalar ÅŸu anda kontrol edilemiyor." }, { status: 502 });
  } finally {
    if (client.usable) await client.logout().catch(() => undefined);
  }
}

export async function POST(request: NextRequest) {
  if (!verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "Oturum aÃ§manÄ±z gerekiyor." }, { status: 401 });
  }
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Ä°stek kaynaÄŸÄ± geÃ§ersiz." }, { status: 403 });

  let payload: { action?: unknown; text?: unknown; uid?: unknown; body?: unknown };
  try { payload = await request.json() as typeof payload; }
  catch { return NextResponse.json({ error: "Request body is invalid." }, { status: 400 }); }

  if (payload.action === "translate") {
    const sourceText = typeof payload.text === "string" ? payload.text.trim() : "";
    if (!sourceText || sourceText.length > 15_000) {
      return NextResponse.json({ error: "Text must contain 1 to 15,000 characters." }, { status: 400 });
    }
    try {
      const chunks: string[] = [];
      let current = "";
      for (const paragraph of sourceText.split(/(?<=\n)/)) {
        if (paragraph.length > 4_500) {
          if (current) { chunks.push(current); current = ""; }
          for (let index = 0; index < paragraph.length; index += 4_500) chunks.push(paragraph.slice(index, index + 4_500));
        } else if (current.length + paragraph.length > 4_500) {
          chunks.push(current);
          current = paragraph;
        } else current += paragraph;
      }
      if (current) chunks.push(current);

      const translated: string[] = [];
      for (const chunk of chunks) {
        const url = new URL("https://translate.googleapis.com/translate_a/single");
        url.searchParams.set("client", "gtx");
        url.searchParams.set("sl", "auto");
        url.searchParams.set("tl", "tr");
        url.searchParams.set("dt", "t");
        url.searchParams.set("q", chunk);
        const response = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(`Google Translate returned ${response.status}`);
        const result = await response.json() as unknown;
        const segments = Array.isArray(result) && Array.isArray(result[0]) ? result[0] : [];
        const translatedChunk = segments.map((segment) => Array.isArray(segment) && typeof segment[0] === "string" ? segment[0] : "").join("");
        if (!translatedChunk) throw new Error("Google Translate returned an empty translation");
        translated.push(translatedChunk);
      }
      return NextResponse.json({ translated: translated.join("") }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error("Email translation failed", error instanceof Error ? error.message : "unknown error");
      return NextResponse.json({ error: "Translation is temporarily unavailable. Please try again." }, { status: 502 });
    }
  }

  const { EMAIL_IMAP_HOST, EMAIL_IMAP_USER, EMAIL_IMAP_PASSWORD, EMAIL_SMTP_HOST, EMAIL_SMTP_USER, EMAIL_SMTP_PASSWORD } = process.env;
  if (!EMAIL_IMAP_HOST || !EMAIL_IMAP_USER || !EMAIL_IMAP_PASSWORD || !EMAIL_SMTP_HOST || !EMAIL_SMTP_USER || !EMAIL_SMTP_PASSWORD) {
    return NextResponse.json({ error: "E-posta gÃ¶nderim ayarlarÄ± sunucuda tamamlanmamÄ±ÅŸ." }, { status: 503 });
  }

  const uid = Number(payload.uid);
  const body = typeof payload.body === "string" ? payload.body.trim() : "";
  if (!Number.isSafeInteger(uid) || uid <= 0 || !body || body.length > 20_000) {
    return NextResponse.json({ error: "GeÃ§erli bir e-posta ve en fazla 20.000 karakterlik yanÄ±t yazÄ±n." }, { status: 400 });
  }

  const imap = new ImapFlow({ host: EMAIL_IMAP_HOST, port: Number(process.env.EMAIL_IMAP_PORT || 993), secure: true, auth: { user: EMAIL_IMAP_USER, pass: EMAIL_IMAP_PASSWORD }, logger: false });
  let smtp: ReturnType<typeof nodemailer.createTransport> | null = null;
  try {
    await imap.connect();
    const lock = await imap.getMailboxLock("INBOX");
    let recipient = "";
    let subject = "";
    let inReplyTo: string | undefined;
    let references: string | string[] | undefined;
    let originalHtml = "";
    let originalText = "";
    try {
      const original = await imap.fetchOne(String(uid), { uid: true, envelope: true, source: true }, { uid: true });
      if (!original || !original.source) return NextResponse.json({ error: "YanÄ±tlanacak e-posta bulunamadÄ±." }, { status: 404 });
      const parsed = await simpleParser(original.source, { keepCidLinks: true });
      recipient = parsed.replyTo?.value[0]?.address || parsed.from?.value[0]?.address || "";
      subject = parsed.subject || "(Konu yok)";
      inReplyTo = parsed.messageId;
      references = parsed.references;
      originalText = (parsed.text || "").slice(0, 30_000);
      originalHtml = safeEmailContent(parsed).html;
    } finally {
      lock.release();
    }
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return NextResponse.json({ error: "Bu e-postada yanÄ±tlanabilecek bir adres bulunamadÄ±." }, { status: 422 });
    }

    smtp = nodemailer.createTransport({
      host: EMAIL_SMTP_HOST,
      port: Number(process.env.EMAIL_SMTP_PORT || 465),
      secure: process.env.EMAIL_SMTP_SECURE !== "false",
      auth: { user: EMAIL_SMTP_USER, pass: EMAIL_SMTP_PASSWORD },
    });
    const replySubject = /^re\s*:/i.test(subject) ? subject : `Re: ${subject}`;
    const quotedText = `<blockquote style="margin:24px 0 0;padding:12px 16px;border-left:3px solid #9ca3af;color:#52525b">${originalHtml}</blockquote>`;
    const replyOptions = {
      from: EMAIL_SMTP_USER,
      to: recipient,
      subject: replySubject,
      text: `${body}\n\n--- Orijinal ileti ---\n${originalText}`,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#202124">${body.split(/\r?\n/).map(htmlEscape).join("<br>")}<br><br>${quotedText}</div>`,
      inReplyTo,
      references: references ? (Array.isArray(references) ? references : [references]).concat(inReplyTo || []) : inReplyTo,
    };
    const rawTransport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
    const generated = await rawTransport.sendMail(replyOptions);
    rawTransport.close();
    await smtp.sendMail({ envelope: generated.envelope, raw: generated.message });
    let sentCopySaved = false;
    try {
      const folders = await imap.list();
      const sentFolder = folders.find(sentMailboxName);
      if (sentFolder && Buffer.isBuffer(generated.message)) {
        sentCopySaved = Boolean(await imap.append(sentFolder.path, generated.message, ["\\Seen", "\\Answered"], new Date()));
      }
    } catch (error) {
      console.error("Sent reply copy could not be saved", error instanceof Error ? (error as NodeJS.ErrnoException).code || error.name : "unknown error");
    }
    let answered = false;
    try {
      const lock = await imap.getMailboxLock("INBOX");
      try { answered = await imap.messageFlagsAdd(String(uid), ["\\Answered"], { uid: true }); }
      finally { lock.release(); }
    } catch (error) {
      console.error("IMAP answered flag update failed", error instanceof Error ? (error as NodeJS.ErrnoException).code || error.name : "unknown error");
    }
    return NextResponse.json({ sent: true, recipient, answered, sentCopySaved }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Email reply failed", error instanceof Error ? (error as NodeJS.ErrnoException).code || error.name : "unknown error");
    return NextResponse.json({ error: "YanÄ±t gÃ¶nderilemedi. E-posta ayarlarÄ±nÄ± kontrol edin." }, { status: 502 });
  } finally {
    smtp?.close();
    if (imap.usable) await imap.logout().catch(() => undefined);
  }
}
