import type { APIRoute } from 'astro';
import { RECAPTCHA_SITE_KEY } from 'astro:env/client';
import { recaptcha } from '../../lib/recaptcha';
import { sendToCrm } from '../../lib/crm';
import { consentNote, formatMobile } from '../../lib/smsConsent';
import { usMobile } from '../../lib/usMobile';

export const prerender = false;

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

// Records an SMS sign-up as a Frappe CRM lead. Its note is the consent record: the time, the number, each choice and the
// exact wording shown, kept as proof of opt-in.
export const POST: APIRoute = async ({ request, clientAddress }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { error: 'bad_request' });
  }

  // Honeypot: real visitors never see this field. Answer "ok" so bots don't retry.
  if (form.get('website')) return json(200, { ok: true, reference: 'ITPC-SMS-RECEIVED' });

  // A file upload in place of a text field counts as empty.
  const text = (key: string) => { const value = form.get(key); return typeof value === 'string' ? value : ''; };
  const phone = usMobile(text('phone'));
  const marketing = form.get('marketing') === 'yes';
  const transactional = form.get('transactional') === 'yes';
  const terms = form.get('terms') === 'yes';
  // A sign-up needs a number, at least one kind of message and the separate terms agreement.
  if (!phone || !(marketing || transactional) || !terms) return json(400, { error: 'invalid' });

  const { RECAPTCHA_SECRET } = process.env;
  if (RECAPTCHA_SECRET && RECAPTCHA_SITE_KEY && (await recaptcha(RECAPTCHA_SECRET, text('g-recaptcha-response'), 'sms_opt_in', 'SMS opt-in form')) === 'rejected') {
    return json(403, { error: 'captcha' });
  }

  // The form asks only for a number, and a CRM lead needs a first name, so the number stands in for it.
  const sent = await sendToCrm('SMS opt-in form', { first_name: formatMobile(phone), mobile_no: `+1${phone}` }, consentNote({ phone, marketing, transactional, request, clientAddress }));
  if (!sent.ok) return json(sent.error === 'not_configured' ? 503 : 502, { error: sent.error === 'not_configured' ? 'not_configured' : 'send_failed' });
  return json(200, { ok: true, reference: sent.lead });
};
