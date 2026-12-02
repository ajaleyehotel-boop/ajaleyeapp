import "server-only";
import nodemailer from "nodemailer";

type PinEmailInput = {
  to: string;
  name: string;
  token: string;
  mode: "set" | "reset";
};

function mailSettings() {
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_APP_PASSWORD?.replaceAll(" ", "");
  const base = process.env.APP_BASE_URL?.trim().replace(/\/$/, "");
  if (process.env.EMAIL_DELIVERY_ENABLED !== "true" || !user || !password || !base) throw new Error("STAFF_PIN_EMAIL_NOT_CONFIGURED");
  const url = new URL(base);
  if (url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && url.hostname === "localhost")) throw new Error("STAFF_PIN_EMAIL_NOT_CONFIGURED");
  return { user, password, base: url.origin, fromName: process.env.MAIL_FROM_NAME?.trim() || "Ajaleye Hotel & Suites" };
}

export function staffPinEmailIsConfigured() {
  try { mailSettings(); return true; } catch { return false; }
}

export async function sendAccountRecoveryEmail(to: string, token: string) {
  const settings = mailSettings();
  const url = `${settings.base}/account-password-reset#token=${encodeURIComponent(token)}`;
  const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: settings.user, pass: settings.password }, disableFileAccess: true, disableUrlAccess: true });
  await transport.sendMail({ from: { name: settings.fromName, address: settings.user }, to, subject: "Reset your Ajaleye account password", text: `Use this private link to reset your account password:\n${url}\n\nThis link expires in 15 minutes and works once. If you did not request this, ignore this message.`, html: `<p>Use this private link to reset your account password:</p><p><a href="${escapeHtml(url)}">Reset account password</a></p><p>This link expires in 15 minutes and works once. If you did not request this, ignore this message.</p>` });
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);

export async function sendStaffPinEmail({ to, name, token, mode }: PinEmailInput) {
  const settings = mailSettings();
  const resetUrl = `${settings.base}/staff-pin-reset#token=${encodeURIComponent(token)}`;
  const action = mode === "set" ? "set" : "reset";
  const transport = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: settings.user, pass: settings.password } });
  await transport.sendMail({
    from: { name: settings.fromName, address: settings.user },
    to,
    subject: `${mode === "set" ? "Set" : "Reset"} your Ajaleye staff PIN`,
    text: `Hello ${name},\n\nUse this private link to ${action} your four-digit staff transaction PIN:\n${resetUrl}\n\nThe link expires in 15 minutes and works once. If you did not request this, ignore this email and tell your manager. Your PIN is never emailed and this link does not sign you in.`,
    html: `<p>Hello ${escapeHtml(name)},</p><p>Use this private link to ${action} your four-digit staff transaction PIN:</p><p><a href="${escapeHtml(resetUrl)}">${mode === "set" ? "Set" : "Reset"} staff PIN</a></p><p>This link expires in 15 minutes and works once. If you did not request this, ignore this email and tell your manager.</p><p>Your PIN is never emailed and this link does not sign you in.</p>`,
  });
}
