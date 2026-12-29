import type { APIRoute } from 'astro';
import { RECAPTCHA_SITE_KEY } from 'astro:env/client';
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

// Every lead is saved in the CRM before anything else is tried, so no missing setting, spam check or limit on texting loses one.
// A text is paid and goes to a number someone typed, so it is sent only when reCAPTCHA passed the visitor, and texts are capped:
// per number and in all per day, and per address per hour. Two per number leaves room for one correction, such as another ZIP
// code. Every text handed to Twilio counts, even one it refuses. Numbers that replied STOP are blocked by Twilio itself (error
// 21610). A request that did not pass reCAPTCHA (failed, or not checked) is
// saved with that in its note, up to `unproven` per address per hour. The counts live in this
// process, which is the site's only one.
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const LIMITS = { number: 2, address: 10, total: 100, unproven: 10 };
let sends: { time: number; phone: string; ip: string }[] = [];
let unproven: { time: number; ip: string }[] = [];

// Requests with the same number and answers share one lead and one outcome for a day: a double click gets the first one's
// result, and trying again after a failed text only sends the text again.
type Outcome = { status: number; body: object };
type Quote = { name: string; phone: string; zip: string; water: string };
type Entry = { time: number; lead: string; noted: boolean; flagged: boolean; outcome?: Promise<Outcome> };
const requests = new Map<string, Entry>();

// The pool quote page: creates a Frappe CRM lead, then texts the visitor to confirm their ZIP code. When the lead is
// saved but no text is sent, the answer says so and the page asks the visitor to call.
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
  const check = RECAPTCHA_SECRET && RECAPTCHA_SITE_KEY
    ? await recaptcha(RECAPTCHA_SECRET, text('g-recaptcha-response'), 'pool_quote', 'Pool quote')
    : 'unchecked';

  const now = Date.now();
  for (const [key, { time }] of requests) if (now - time > DAY) requests.delete(key);
  const key = JSON.stringify([phone, name, zip, water]);
  const entry: Entry = requests.get(key) ?? { time: now, lead: '', noted: false, flagged: false };
  if (!entry.outcome) {
    // The last address is the one our own proxy added; a visitor can write anything in front of it.
    const ip = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || clientAddress;
    if (check !== 'ok') {
      unproven = unproven.filter(({ time }) => now - time < HOUR);
      if (unproven.filter((request) => request.ip === ip).length >= LIMITS.unproven) {
        console.error('Pool quote: too many requests without a passed reCAPTCHA from one address');
        return json(429, { error: 'too_many' });
      }
      unproven.push({ time: now, ip });
    }
    requests.set(key, entry);
    entry.outcome = leadThenText(entry, check, ip, { name, phone, zip, water }, [
      `Received: ${new Date(now).toISOString()}`,
      `Spam check: ${{ ok: 'passed', unchecked: 'not run', rejected: 'FAILED, so this may be spam' }[check]}`,
      `Page: ${text('page').slice(0, 1000) || '(not sent)'}`,
      `Came from: ${text('referrer').slice(0, 300) || '(not sent)'}`,
      `IP address: ${ip}`,
      `Browser: ${request.headers.get('user-agent') ?? '(not sent)'}`,
    ]);
  }
  const { status, body } = await entry.outcome;
  // A lead, a text or a "No text sent" note that failed can be tried again.
  if (status !== 200 || ('text' in body && body.text === 'not_sent' && !entry.flagged)) entry.outcome = undefined;
  return json(status, body);
};

// Why this visitor gets no text, or an empty string when one can be sent.
function noTextReason(sms: ReturnType<typeof smsSettings>, check: 'ok' | 'rejected' | 'unchecked', phone: string, ip: string): string {
  if (!sms) return 'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER are not all set';
  if (check !== 'ok') return check === 'rejected' ? 'the visitor did not pass reCAPTCHA' : 'reCAPTCHA could not be checked';
  const now = Date.now();
  sends = sends.filter(({ time }) => now - time < DAY);
  const over = sends.length >= LIMITS.total
    || sends.filter((send) => send.phone === phone).length >= LIMITS.number
    || sends.filter((send) => send.ip === ip && now - send.time < HOUR).length >= LIMITS.address;
  return over ? 'the texting limit was reached' : '';
}

async function leadThenText(entry: Entry, check: 'ok' | 'rejected' | 'unchecked', ip: string, { name, phone, zip, water }: Quote, visit: string[]): Promise<Outcome> {
  const lead = { first_name: name, mobile_no: `+1${phone}` };
  if (!entry.noted) {
    const saved = await sendToCrm('Pool quote', lead, {
      title: 'Pool quote by text',
      lines: ['Pool type: Inground', `Water today: ${water}`, `ZIP code: ${zip} (${serviceZips[zip]})`, '', ...visit, '', 'Text consent shown on the form:', consentText(settings.name)],
    }, entry.lead);
    entry.lead = saved.lead;
    if (!saved.ok) return saved.error === 'not_configured' ? { status: 503, body: { error: 'not_configured' } } : { status: 502, body: { error: 'send_failed' } };
    entry.noted = true;
  }
  const addNote = async (title: string, line: string) => (await sendToCrm('Pool quote', lead, { title, lines: [line] }, entry.lead)).ok;
  // Tells whoever opens the lead that the visitor is not waiting on a text. One note per lead is enough.
  const flag = async (reason: string) => {
    console.error(`Pool quote: lead ${entry.lead} was saved but not texted: ${reason}`);
    if (entry.flagged) return;
    entry.flagged = await addNote('No text sent: call this lead', `The confirmation text was not sent: ${reason}.`);
  };
  const sms = smsSettings();
  const reason = noTextReason(sms, check, phone, ip);
  if (!sms || reason) {
    await flag(reason);
    return { status: 200, body: { lead: 'saved', text: 'not_sent' } };
  }
  sends.push({ time: Date.now(), phone, ip });
  const message = `Hi ${name}, it's ${poolQuote.ownerName} with ${settings.name}. Reply YES to confirm ${zip} is your zip code and I'll text you your pool service price. Reply STOP to opt out.`;
  const sent = await sendSms(sms, `+1${phone}`, message);
  if (sent !== 'sent') {
    await flag(sent === 'refused' ? 'Twilio cannot text this number' : 'Twilio did not send it');
    return { status: 502, body: { error: sent === 'refused' ? 'text_refused' : 'text_failed' } };
  }
  if (entry.flagged) entry.flagged = !(await addNote('Text sent on a later try', 'The confirmation text has now been sent, so the "No text sent" note no longer applies.'));
  return { status: 200, body: { lead: 'saved', text: 'sent', from: formatMobile(sms.from) } };
}
