import type { APIRoute } from 'astro';
import { RECAPTCHA_SITE_KEY } from 'astro:env/client';
import { interests } from '../../lib/content';
import { recaptcha } from '../../lib/recaptcha';
import { sendToCrm } from '../../lib/crm';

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

  // Checked after the cheap field checks and before anything is sent. Off until both the secret and RECAPTCHA_SITE_KEY are set.
  const { RECAPTCHA_SECRET } = process.env;
  if (RECAPTCHA_SECRET && RECAPTCHA_SITE_KEY && (await recaptcha(RECAPTCHA_SECRET, v('g-recaptcha-response'), 'quote', 'Quote form')) === 'rejected') {
    return json(403, { error: 'captcha' });
  }

  // The CRM lead's name (for example CRM-LEAD-2026-00042) is the reference.
  const [first, ...rest] = q.name.split(/\s+/);
  const sent = await sendToCrm('Quote form', { first_name: first, last_name: rest.join(' '), email: q.email, mobile_no: q.phone }, {
    title: `Quote request: ${q.interest}`,
    lines: [`Interested in: ${q.interest}`, `ZIP code: ${q.zip}`, '', q.message || '(no message)'],
  });
  if (!sent.ok) return json(sent.error === 'not_configured' ? 503 : 502, { error: sent.error === 'not_configured' ? 'not_configured' : 'send_failed' });
  return json(200, { ok: true, reference: sent.lead });
};
