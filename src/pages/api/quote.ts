import type { APIRoute } from 'astro';
import { randomInt } from 'node:crypto';
import { interests, settings } from '../../lib/content';
import { recaptcha } from '../../lib/recaptcha';
import { sendToTeam } from '../../lib/mail';

export const prerender = false;

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

export const POST: APIRoute = async ({ request }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { error: 'bad_request' });
  }

  // Honeypot: real visitors never see this field. Answer "ok" so bots don't retry.
  if (form.get('website')) return json(200, { ok: true, reference: 'ITPC-RECEIVED' });

  const v = (key: string) => String(form.get(key) ?? '').trim();
  const q = {
    name: v('name'),
    email: v('email'),
    phone: v('phone'),
    zip: v('zipCode'),
    interest: v('interest'),
    message: v('message'),
  };
  // Same limits as the form: the email and the phone number are both required.
  const valid =
    q.name.length >= 2 && q.name.length <= 120 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.email) && q.email.length <= 320 &&
    q.phone.length >= 1 && q.phone.length <= 40 &&
    /^\d{5}(-\d{4})?$/.test(q.zip) &&
    interests.includes(q.interest) &&
    q.message.length <= 2000;
  if (!valid) return json(400, { error: 'invalid' });

  // Checked after the cheap field checks and before anything is sent. Off until both the secret (Coolify) and the site key (Site settings) are set.
  const { RECAPTCHA_SECRET } = process.env;
  if (RECAPTCHA_SECRET && settings.recaptchaSiteKey && (await recaptcha(RECAPTCHA_SECRET, String(form.get('g-recaptcha-response') ?? ''), 'quote', 'Quote form')) === 'rejected') {
    return json(403, { error: 'captcha' });
  }

  // No database: the reference is a short random code shown to the visitor and included in the email subject.
  const reference = `ITPC-${String(randomInt(0, 100_000)).padStart(5, '0')}`;
  const sent = await sendToTeam('Quote form', {
    replyTo: { name: q.name, address: q.email },
    subject: `Quote request ${reference}: ${q.interest}`,
    text: [
      `Reference: ${reference}`,
      `Name: ${q.name}`,
      `Phone: ${q.phone}`,
      `Email: ${q.email}`,
      `Zip: ${q.zip}`,
      `Interested in: ${q.interest}`,
      '',
      q.message || '(no message)',
    ].join('\n'),
  });
  if (sent === 'not_configured') return json(503, { error: 'not_configured' });
  if (sent === 'failed') return json(502, { error: 'send_failed' });
  return json(200, { ok: true, reference });
};
