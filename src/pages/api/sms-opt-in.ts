import type { APIRoute } from 'astro';
import { randomInt } from 'node:crypto';
import { settings } from '../../lib/content';
import { recaptcha } from '../../lib/recaptcha';
import { sendToTeam } from '../../lib/mail';
import { smsConsent, usMobile } from '../../lib/smsConsent';

export const prerender = false;

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

// Records an SMS sign-up. There is no database: the consent record is emailed to the team (LEAD_TO), with the time, the
// number, each choice and the exact wording shown, so it can be kept as proof of opt-in.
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
  if (RECAPTCHA_SECRET && settings.recaptchaSiteKey && (await recaptcha(RECAPTCHA_SECRET, text('g-recaptcha-response'), 'sms_opt_in', 'SMS opt-in form')) === 'rejected') {
    return json(403, { error: 'captcha' });
  }

  const reference = `ITPC-SMS-${String(randomInt(0, 100_000)).padStart(5, '0')}`;
  const formatted = `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}`;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || clientAddress;
  const sent = await sendToTeam('SMS opt-in form', {
    subject: `SMS opt-in ${reference}: ${formatted}`,
    text: [
      `Reference: ${reference}`,
      `Received: ${new Date().toISOString()}`,
      `Mobile number: ${formatted} (+1${phone})`,
      `Marketing messages: ${marketing ? 'YES' : 'no'}`,
      `Transactional messages: ${transactional ? 'YES' : 'no'}`,
      `Agreed to Terms of Service and Privacy Policy: YES`,
      `Page: ${request.headers.get('referer') ?? '(not sent)'}`,
      `IP address: ${ip}`,
      `Browser: ${request.headers.get('user-agent') ?? '(not sent)'}`,
      '',
      'Wording shown on the form:',
      `[${marketing ? 'x' : ' '}] ${smsConsent.marketing.title}: ${smsConsent.marketing.text}`,
      `[${transactional ? 'x' : ' '}] ${smsConsent.transactional.title}: ${smsConsent.transactional.text}`,
      `[x] ${smsConsent.terms}`,
      smsConsent.rates,
      smsConsent.stopHelp,
    ].join('\n'),
  });
  if (sent === 'not_configured') return json(503, { error: 'not_configured' });
  if (sent === 'failed') return json(502, { error: 'send_failed' });
  return json(200, { ok: true, reference });
};
