import nodemailer from 'nodemailer';

// Sends one plain-text email to LEAD_TO through the SMTP account in the Coolify variables.
// 'not_configured' when a variable is missing, 'failed' when the mail server says no; the log says which.
export async function sendToTeam(logLabel: string, mail: { replyTo?: { name: string; address: string }; subject: string; text: string }): Promise<'sent' | 'not_configured' | 'failed'> {
  const { SMTP_HOST = 'smtp.protonmail.ch', SMTP_PORT = '587', SMTP_USER, SMTP_TOKEN, LEAD_TO } = process.env;
  if (!SMTP_USER || !SMTP_TOKEN || !LEAD_TO) {
    console.error(`${logLabel}: SMTP_USER, SMTP_TOKEN and LEAD_TO must be set`);
    return 'not_configured';
  }
  const port = Number(SMTP_PORT);
  try {
    await nodemailer
      .createTransport({
        host: SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: true,
        auth: { user: SMTP_USER, pass: SMTP_TOKEN },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      })
      .sendMail({
        from: { name: 'Island Time Pool Care website', address: SMTP_USER }, // Proton only sends as the authenticated address
        to: LEAD_TO,
        ...mail,
      });
    return 'sent';
  } catch (err) {
    // Log why the mail server said no, never the visitor's details: the error code, the SMTP reply code and the server's one-line reply
    // (for example "535 5.7.8 Authentication failed") say what to fix. The message and the visitor's fields stay out of the log.
    const { code, responseCode, command, response } = err as { code?: string; responseCode?: number; command?: string; response?: string };
    console.error(`${logLabel}: send failed`, code ?? 'unknown', responseCode ?? '', command ?? '', String(response ?? '').split('\n')[0].slice(0, 200));
    return 'failed';
  }
}
