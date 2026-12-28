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

// A number that was just texted is not texted again: a repeat within ten minutes gets the same answer and no second lead.
// The stored answer is the first request's own outcome, so a double click never hears "sent" for a text that failed.
const REPEAT_MS = 10 * 60_000;
type Outcome = { status: number; body: object };
const recent = new Map<string, { time: number; outcome: Promise<Outcome> }>();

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

  const { RECAPTCHA_SECRET } = process.env;
  if (RECAPTCHA_SECRET && settings.recaptchaSiteKey && (await recaptcha(RECAPTCHA_SECRET, text('g-recaptcha-response'), 'pool_quote', 'Pool quote')) === 'rejected') {
    return json(403, { error: 'captcha' });
  }

  const sms = smsSettings();
  if (!sms) {
    console.error('Pool quote: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER must be set');
    return json(503, { error: 'not_configured' });
  }

  const now = Date.now();
  for (const [number, { time }] of recent) if (now - time > REPEAT_MS) recent.delete(number);
  let entry = recent.get(phone);
  if (!entry) {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || clientAddress;
    const lines = [
      'Pool type: Inground',
      `Water today: ${water}`,
      `ZIP code: ${zip} (${serviceZips[zip]})`,
      '',
      `Received: ${new Date(now).toISOString()}`,
      `Page: ${text('page').slice(0, 1000) || '(not sent)'}`,
      `Came from: ${text('referrer').slice(0, 300) || '(not sent)'}`,
      `IP address: ${ip}`,
      `Browser: ${request.headers.get('user-agent') ?? '(not sent)'}`,
      '',
      'Text consent shown on the form:',
      consentText(settings.name),
    ];
    entry = { time: now, outcome: leadThenText(sms, { name, phone, zip, lines }) };
    recent.set(phone, entry);
  }
  const { status, body } = await entry.outcome;
  // Anything but a sent text can be tried again.
  if (status !== 200 && recent.get(phone) === entry) recent.delete(phone);
  return json(status, body);
};

async function leadThenText(sms: NonNullable<ReturnType<typeof smsSettings>>, { name, phone, zip, lines }: { name: string; phone: string; zip: string; lines: string[] }): Promise<Outcome> {
  const lead = await sendToCrm('Pool quote', { first_name: name, mobile_no: `+1${phone}` }, { title: 'Pool quote by text', lines });
  if (!lead.ok) return lead.error === 'not_configured' ? { status: 503, body: { error: 'not_configured' } } : { status: 502, body: { error: 'send_failed' } };
  const message = `Hi ${name}, it's ${poolQuote.ownerName} with ${settings.name}. Reply YES to confirm ${zip} is your zip code and I'll text you your pool service price. Reply STOP to opt out.`;
  if (!(await sendSms(sms, `+1${phone}`, message))) return { status: 502, body: { error: 'text_failed' } };
  return { status: 200, body: { ok: true, from: formatMobile(sms.from) } };
}
