import { NextRequest, NextResponse } from "next/server";
import { ImapFlow } from "imapflow";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth";

type MailNotification = { uid: number; subject: string; from: string; date: string };

export async function GET(request: NextRequest) {
  if (!verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "Oturum aÃ§manÄ±z gerekiyor." }, { status: 401 });
  }

  const { EMAIL_IMAP_HOST, EMAIL_IMAP_USER, EMAIL_IMAP_PASSWORD } = process.env;
  if (!EMAIL_IMAP_HOST || !EMAIL_IMAP_USER || !EMAIL_IMAP_PASSWORD) {
    return NextResponse.json({ error: "E-posta hesabÄ± sunucuya yapÄ±landÄ±rÄ±lmamÄ±ÅŸ." }, { status: 503 });
  }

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
      const exists = mailbox && typeof mailbox === "object" && "exists" in mailbox ? Number(mailbox.exists) : 0;
      if (!exists) return NextResponse.json({ messages: [] }, { headers: { "Cache-Control": "no-store" } });
      const start = Math.max(1, exists - 4);
      const messages: MailNotification[] = [];
      for await (const message of client.fetch(`${start}:*`, { uid: true, envelope: true, internalDate: true })) {
        const from = message.envelope?.from?.[0];
        const mailboxName = from?.name?.trim();
        messages.push({
          uid: message.uid,
          subject: message.envelope?.subject?.trim() || "(Konu yok)",
          from: mailboxName || from?.address || "Bilinmeyen gÃ¶nderen",
          date: new Date(message.internalDate || message.envelope?.date || Date.now()).toISOString(),
        });
      }
      return NextResponse.json({ messages }, { headers: { "Cache-Control": "no-store" } });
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
