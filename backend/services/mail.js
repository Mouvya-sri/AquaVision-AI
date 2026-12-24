import nodemailer from "nodemailer";

/**
 * Create a mail dispatcher for password reset messages.
 * Uses SMTP when configured; in non-production environments without SMTP,
 * logs the reset link to the server console (never in HTTP responses).
 */
export function createMailService(config) {
  let transporter = null;

  if (config.smtp.host) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user
        ? {
            user: config.smtp.user,
            pass: config.smtp.pass,
          }
        : undefined,
    });
  }

  return {
    async sendPasswordResetEmail({ to, fullName, resetUrl, token, expiresMinutes }) {
      if (typeof config.onResetEmailPreview === "function") {
        config.onResetEmailPreview({ to, fullName, resetUrl, token, expiresMinutes });
      }

      if (transporter) {
        await transporter.sendMail({
          from: config.smtp.from,
          to,
          subject: "AquaSentinel — Reset your password",
          text: [
            `Hello ${fullName},`,
            "",
            "We received a request to reset your AquaSentinel password.",
            `Use the link below within ${expiresMinutes} minutes (single use):`,
            resetUrl,
            "",
            "If you did not request a password reset, you can safely ignore this email.",
          ].join("\n"),
          html: `
            <div style="font-family: sans-serif; background: #061724; color: #eaf7f8; padding: 32px; border-radius: 6px;">
              <h2 style="color: #68e1df; margin-top: 0;">AquaSentinel Password Reset</h2>
              <p>Hello ${escapeHtml(fullName)},</p>
              <p>We received a request to reset your AquaSentinel account password. This link expires in ${expiresMinutes} minutes and can only be used once.</p>
              <p style="margin: 24px 0;">
                <a href="${escapeHtml(resetUrl)}" style="background: #68e1df; color: #06202c; padding: 12px 20px; text-decoration: none; font-weight: 700; border-radius: 3px;">Reset Password</a>
              </p>
              <p style="color: #9ab3bd; font-size: 13px;">If you did not request this, you can safely ignore this message.</p>
            </div>
          `,
        });
        return;
      }

      if (config.isProd) {
        console.warn("[AquaSentinel Mail] SMTP is not configured; password reset email could not be delivered.");
        return;
      }

      if (config.nodeEnv !== "test") {
        console.info(
          `\n[AquaSentinel Dev Mail] Password reset requested for ${to} (valid ${expiresMinutes}m):\n  ${resetUrl}\n`,
        );
      }
    },
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
