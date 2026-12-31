// Outbound mail for Mitigo: invites, digests and notification email.
// Configured by environment - no mailer configured means mail is skipped
// gracefully (the in-app notification inbox always works):
//   SMTP: MITIGO_SMTP_HOST (+ MITIGO_SMTP_PORT/USER/PASS/SECURE)
//   fallback: MITIGO_RESEND_API_KEY (https://api.resend.com/emails)
// Sender: MITIGO_MAIL_FROM (default "Mitigo <no-reply@localhost>")

let transporter = null;
let transporterTried = false;

export function mailConfigured() {
  return !!(process.env.MITIGO_SMTP_HOST || process.env.MITIGO_RESEND_API_KEY);
}

function fromAddress() {
  return String(process.env.MITIGO_MAIL_FROM || "").trim() || "Mitigo <no-reply@localhost>";
}

async function smtpTransport() {
  if (transporterTried) return transporter;
  transporterTried = true;
  try {
    const nodemailer = (await import("nodemailer")).default;
    transporter = nodemailer.createTransport({
      host: process.env.MITIGO_SMTP_HOST,
      port: Number(process.env.MITIGO_SMTP_PORT || 587),
      secure: String(process.env.MITIGO_SMTP_SECURE || "") === "true",
      auth: process.env.MITIGO_SMTP_USER
        ? { user: process.env.MITIGO_SMTP_USER, pass: process.env.MITIGO_SMTP_PASS || "" }
        : undefined,
    });
  } catch {
    transporter = null;
  }
  return transporter;
}

export async function sendMail({ to, subject, text, html }) {
  if (!to) return { skipped: true, reason: "no recipient" };
  if (process.env.MITIGO_SMTP_HOST) {
    const tx = await smtpTransport();
    if (!tx) return { skipped: true, reason: "SMTP transport unavailable" };
    const info = await tx.sendMail({ from: fromAddress(), to, subject, text, html });
    return { ok: true, id: info.messageId || "" };
  }
  if (process.env.MITIGO_RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.MITIGO_RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: fromAddress(), to: [to], subject, text, html }),
    });
    if (!res.ok) throw new Error("Resend answered HTTP " + res.status);
    const data = await res.json().catch(() => ({}));
    return { ok: true, id: data.id || "" };
  }
  return {
    skipped: true,
    reason: "No mailer configured (set MITIGO_SMTP_* or MITIGO_RESEND_API_KEY)",
  };
}
