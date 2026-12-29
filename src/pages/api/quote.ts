import type { APIRoute } from 'astro';
import { RECAPTCHA_SITE_KEY } from 'astro:env/client';
import { interests } from '../../lib/content';
import { recaptcha } from '../../lib/recaptcha';
import { sendToCrm, type CrmLead } from '../../lib/crm';
import { consentNote } from '../../lib/smsConsent';
import { usMobile } from '../../lib/usMobile';

export const prerender = false;

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

// Leads whose notes are not all saved yet, by the visitor's details. Sending the form again within a day finishes that lead
// instead of making a second one. `quoteNote` is the quote note already on it. Kept in this process, the site's only one.
const DAY = 24 * 60 * 60_000;
const unfinished = new Map<string, { time: number; lead: string; quoteNote: string }>();

type Note = { title: string; lines: string[] };

async function saveLead(lead: CrmLead, quoteNote: Note, consent: Note | null) {
  const now = Date.now();
  for (const [key, { time }] of unfinished) if (now - time > DAY) unfinished.delete(key);
  const key = JSON.stringify(lead);
  const quote = JSON.stringify(quoteNote);
  const earlier = unfinished.get(key);
  let quoteSaved = earlier?.quoteNote ?? '';
  const save = (note: Note, existing?: string) => sendToCrm('Quote form', lead, note, existing);

  let sent: Awaited<ReturnType<typeof sendToCrm>> = { ok: true, lead: earlier?.lead ?? '' };
  if (quoteSaved !== quote) {
    sent = await save(quoteNote, sent.lead);
    if (sent.ok) quoteSaved = quote;
  }
  if (sent.ok && consent) sent = await save(consent, sent.lead);

  if (sent.ok) unfinished.delete(key);
  else if (sent.lead) unfinished.set(key, { time: earlier?.time ?? now, lead: sent.lead, quoteNote: quoteSaved });
  return sent;
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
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
  // Texts are optional. Choosing either kind needs a US mobile number and the separate terms agreement.
  const marketing = v('marketing') === 'yes';
  const transactional = v('transactional') === 'yes';
  const texts = marketing || transactional;
  const mobile = usMobile(q.phone);
  if (!valid || (texts && (!mobile || v('terms') !== 'yes'))) return json(400, { error: 'invalid' });

  // Checked after the cheap field checks and before anything is sent. Off until both the secret and RECAPTCHA_SITE_KEY are set.
  const { RECAPTCHA_SECRET } = process.env;
  if (RECAPTCHA_SECRET && RECAPTCHA_SITE_KEY && (await recaptcha(RECAPTCHA_SECRET, v('g-recaptcha-response'), 'quote', 'Quote form')) === 'rejected') {
    return json(403, { error: 'captcha' });
  }

  // The CRM lead's name (for example CRM-LEAD-2026-00042) is the reference.
  const [first, ...rest] = q.name.split(/\s+/);
  const lead = { first_name: first, last_name: rest.join(' '), email: q.email, mobile_no: q.phone };
  const quoteNote = {
    title: `Quote request: ${q.interest}`,
    lines: [`Interested in: ${q.interest}`, `ZIP code: ${q.zip}`, '', q.message || '(no message)'],
  };
  // The consent record is its own note on the same lead, as on the SMS sign-up page.
  const consent = texts && mobile ? consentNote({ phone: mobile, marketing, transactional, request, clientAddress }) : null;
  const sent = await saveLead(lead, quoteNote, consent);
  if (!sent.ok) return json(sent.error === 'not_configured' ? 503 : 502, { error: sent.error === 'not_configured' ? 'not_configured' : 'send_failed' });
  return json(200, { ok: true, reference: sent.lead });
};
