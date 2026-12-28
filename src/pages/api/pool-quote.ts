import type { APIRoute } from 'astro';
import { settings } from '../../lib/content';
import { recaptcha } from '../../lib/recaptcha';
import { sendToCrm } from '../../lib/crm';
import { sendSms, smsSettings } from '../../lib/sms';
import { consentText, formatMobile, mobileProblem, nameProblem, poolQuote, serviceZips, tenDigits } from '../../lib/poolQuote';

export const prerender = false;

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

// Every accepted request sends a paid text to a number someone typed, so sends are capped: per number and in all per day, and
// per address per hour. Two per number leaves room for one correction, such as another ZIP code. Every text handed to Twilio counts,
// even one it refuses. Numbers that replied STOP are blocked by Twilio itself (error 21610). The counts live in this process,
// which is the site's only one.
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const LIMITS = { number: 2, address: 10, total: 100 };
let sends: { time: number; phone: string; ip: string }[] = [];

// Requests with the same number and answers share one lead and one outcome for a day: a double click gets the first one's
// result, and trying again after a failed text only sends the text again.
type Outcome = { status: number; body: object };
type Quote = { name: string; phone: string; zip: string; water: string };
const requests = new Map<string, { time: number; lead: string; noted: boolean; outcome?: Promise<Outcome> }>();

// The pool quote page: creates a Frappe CRM lead, then texts the visitor to confirm their ZIP code.
export const POST: APIRoute = async ({ request, clientAddress }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(400, { error: 'bad_request' });
  }
  // A file upload in place of a text field counts as empty.
  const text = (key: string) => { const value = form.get(key); return typeof value === 'string' ? value.trim() : ''; };

  // Honeypot: real visitors never see this field. Answer "ok" so bots don't retry.
  if (text('website')) return json(200, { ok: true });

  const name = text('firstName');
  const phone = tenDigits(text('phone'));
  const zip = text('zip');
  const water = text('water');
  if (nameProblem(name) || mobileProblem(phone) || !Object.hasOwn(serviceZips, zip) || !poolQuote.waterLevels.some((level) => level.label === water)) {
    return json(400, { error: 'invalid' });
  }

  // Unlike the other forms, this one refuses to run without a working reCAPTCHA check, a Twilio number or the CRM.
  const { RECAPTCHA_SECRET } = process.env;
  const sms = smsSettings();
  if (!sms || !RECAPTCHA_SECRET || !settings.recaptchaSiteKey) {
    console.error('Pool quote: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER, RECAPTCHA_SECRET and the reCAPTCHA site key must be set');
    return json(503, { error: 'not_configured' });
  }
  const check = await recaptcha(RECAPTCHA_SECRET, text('g-recaptcha-response'), 'pool_quote', 'Pool quote');
  if (check === 'rejected') return json(403, { error: 'captcha' });
  if (check === 'unchecked') return json(503, { error: 'captcha_unavailable' });

  const now = Date.now();
  for (const [key, { time }] of requests) if (now - time > DAY) requests.delete(key);
  const key = JSON.stringify([phone, name, zip, water]);
  const entry = requests.get(key) ?? { time: now, lead: '', noted: false };
  if (!entry.outcome) {
    // The last address is the one our own proxy added; a visitor can write anything in front of it.
    const ip = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || clientAddress;
    sends = sends.filter(({ time }) => now - time < DAY);
    const over = sends.length >= LIMITS.total
      || sends.filter((send) => send.phone === phone).length >= LIMITS.number
      || sends.filter((send) => send.ip === ip && now - send.time < HOUR).length >= LIMITS.address;
    if (over) {
      console.error('Pool quote: sending limit reached');
      return json(429, { error: 'too_many' });
    }
    const send = { time: now, phone, ip };
    sends.push(send);
    requests.set(key, entry);
    entry.outcome = leadThenText(entry, sms, { name, phone, zip, water }, [
      `Received: ${new Date(now).toISOString()}`,
      `Page: ${text('page').slice(0, 1000) || '(not sent)'}`,
      `Came from: ${text('referrer').slice(0, 300) || '(not sent)'}`,
      `IP address: ${ip}`,
      `Browser: ${request.headers.get('user-agent') ?? '(not sent)'}`,
    ]).finally(() => {
      // Without a complete lead no text was tried, so a CRM outage does not use up the limits.
      if (!entry.noted) sends = sends.filter((other) => other !== send);
    });
  }
  const { status, body } = await entry.outcome;
  // Anything but a sent text can be tried again.
  if (status !== 200) entry.outcome = undefined;
  return json(status, body);
};

async function leadThenText(entry: { lead: string; noted: boolean }, sms: NonNullable<ReturnType<typeof smsSettings>>, { name, phone, zip, water }: Quote, visit: string[]): Promise<Outcome> {
  if (!entry.noted) {
    const lead = await sendToCrm('Pool quote', { first_name: name, mobile_no: `+1${phone}` }, {
      title: 'Pool quote by text',
      lines: ['Pool type: Inground', `Water today: ${water}`, `ZIP code: ${zip} (${serviceZips[zip]})`, '', ...visit, '', 'Text consent shown on the form:', consentText(settings.name)],
    }, entry.lead);
    entry.lead = lead.lead;
    if (!lead.ok) return lead.error === 'not_configured' ? { status: 503, body: { error: 'not_configured' } } : { status: 502, body: { error: 'send_failed' } };
    entry.noted = true;
  }
  const message = `Hi ${name}, it's ${poolQuote.ownerName} with ${settings.name}. Reply YES to confirm ${zip} is your zip code and I'll text you your pool service price. Reply STOP to opt out.`;
  const sent = await sendSms(sms, `+1${phone}`, message);
  if (sent !== 'sent') return { status: 502, body: { error: sent === 'refused' ? 'text_refused' : 'text_failed' } };
  return { status: 200, body: { ok: true, from: formatMobile(sms.from) } };
}
