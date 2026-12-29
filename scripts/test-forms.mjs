import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

// Runs the built server (run `npm run build` first) against stand-ins for Frappe CRM, Twilio and Google reCAPTCHA, and checks what /api/quote,
// /api/sms-opt-in and /api/pool-quote accept, what they send, and that a CRM failure reaches the visitor as an error.
const site = new URL('../', import.meta.url);

// The stand-in CRM records each request. `failOn` names a doctype it refuses, and `failOnTitle` the start of a note title, to test failures. `crmDelay` slows its answers.
const received = [];
let failOn = '';
let failOnTitle = '';
let crmDelay = 0;
let counter = 0;
const crm = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', async () => {
    const doctype = decodeURIComponent(req.url.replace('/api/resource/', ''));
    received.push({ method: req.method, doctype, auth: req.headers.authorization, body: JSON.parse(raw) });
    const { title } = received.at(-1).body;
    res.setHeader('Content-Type', 'application/json');
    if (crmDelay) await new Promise((resolve) => setTimeout(resolve, crmDelay));
    if (doctype === failOn || (failOnTitle && title?.startsWith(failOnTitle))) return res.writeHead(417).end(JSON.stringify({ exc_type: 'ValidationError' }));
    res.end(JSON.stringify({ data: { name: doctype === 'CRM Lead' ? `CRM-LEAD-2026-${String(++counter).padStart(5, '0')}` : 'note-1' } }));
  });
});
await new Promise((resolve) => crm.listen(0, '127.0.0.1', resolve));

// The stand-in Twilio records each text, and answers with `textError` (an HTTP status and error code) while it is set.
const texts = [];
let textError = null;
const twilio = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    texts.push({ url: req.url, auth: req.headers.authorization, ...Object.fromEntries(new URLSearchParams(raw)) });
    res.writeHead(textError?.status ?? 201, { 'Content-Type': 'application/json' }).end(JSON.stringify(textError ? { code: textError.code } : { sid: 'SM1', status: 'queued' }));
  });
});
await new Promise((resolve) => twilio.listen(0, '127.0.0.1', resolve));

// The stand-in Google passes the token "person", rejects others, and answers with an error page while `captchaDown` is on.
let captchaDown = false;
const google = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => res.end(captchaDown ? '<html>' : JSON.stringify({ success: new URLSearchParams(raw).get('response') === 'person', score: 0.9, action: 'pool_quote' })));
});
await new Promise((resolve) => google.listen(0, '127.0.0.1', resolve));

const start = async (port, extra) => {
  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(port), ...extra };
  if (!extra.RECAPTCHA_SECRET) delete env.RECAPTCHA_SECRET;
  for (const name of Object.keys(extra).filter((key) => extra[key] === undefined)) delete env[name];
  const server = spawn(process.execPath, ['server.mjs'], { cwd: site, env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => String(chunk).includes('listening') && resolve());
    server.on('exit', (code) => reject(new Error(`server exited (${code})`)));
  });
  return server;
};
const crmEnv = { FRAPPE_URL: `http://127.0.0.1:${crm.address().port}`, FRAPPE_API_KEY: 'key123', FRAPPE_API_SECRET: 'secret456' };
const twilioEnv = { TWILIO_API_URL: `http://127.0.0.1:${twilio.address().port}`, TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'token789', TWILIO_FROM_NUMBER: '+18323044099' };
const captchaEnv = { RECAPTCHA_SECRET: 'secret', RECAPTCHA_VERIFY_URL: `http://127.0.0.1:${google.address().port}` };
const configured = await start(4399, crmEnv);
const poolServer = await start(4395, { ...crmEnv, ...twilioEnv, ...captchaEnv });
const noCaptcha = await start(4394, { ...crmEnv, ...twilioEnv });
const unconfigured = await start(4398, { FRAPPE_URL: undefined, FRAPPE_API_KEY: undefined, FRAPPE_API_SECRET: undefined });
const noCrm = await start(4393, { ...twilioEnv, ...captchaEnv, FRAPPE_URL: undefined, FRAPPE_API_KEY: undefined, FRAPPE_API_SECRET: undefined });
const noTwilio = await start(4396, { ...crmEnv, ...captchaEnv, TWILIO_ACCOUNT_SID: undefined, TWILIO_AUTH_TOKEN: undefined, TWILIO_FROM_NUMBER: undefined });

const post = async (path, fields, port = 4399, headers = {}) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', body, headers });
  return { status: res.status, body: await res.json() };
};
const sms = { phone: '(832) 555-0123', marketing: 'yes', transactional: 'yes', terms: 'yes' };
const settings = JSON.parse(readFileSync(new URL('content/settings.json', site), 'utf8'));
const quote = { name: 'Jane Q Smith', email: 'jane@example.com', phone: '(832) 555-0199', zipCode: '77375', interest: settings.quote.interests[0], message: 'Green <b>pool</b>' };

try {
  // The SMS form on the page sends exactly the fields the endpoint reads, and no box starts checked.
  const html = readFileSync(new URL('dist/client/sms-opt-in/index.html', site), 'utf8');
  const form = html.match(/<form class="estimate-form sms-form"[\s\S]*?<\/form>/)[0];
  assert.deepEqual([...form.matchAll(/\bname="([^"]+)"/g)].map((m) => m[1]).sort((a, b) => a.localeCompare(b)), ['marketing', 'phone', 'terms', 'transactional', 'website']);
  for (const [box] of form.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)) assert.doesNotMatch(box, /\bchecked\b/, `A consent box starts checked: ${box}`);

  // An SMS sign-up becomes a lead with the number, and a note recording each choice.
  received.length = 0;
  assert.deepEqual(await post('/api/sms-opt-in', { ...sms, transactional: '' }), { status: 200, body: { ok: true, reference: 'CRM-LEAD-2026-00001' } });
  assert.equal(received.length, 2);
  const [lead, note] = received;
  assert.equal(lead.auth, 'token key123:secret456');
  assert.deepEqual(lead.body, { first_name: '(832) 555-0123', mobile_no: '+18325550123', status: 'New', source: 'Website' });
  assert.equal(note.doctype, 'FCRM Note');
  assert.equal(note.body.reference_doctype, 'CRM Lead');
  assert.equal(note.body.reference_docname, 'CRM-LEAD-2026-00001');
  assert.match(note.body.content, /Marketing messages: YES/);
  assert.match(note.body.content, /Transactional messages: no/);

  // Accepted: either message type alone, or both, with a 10-digit number or one with a leading 1.
  for (const fields of [sms, { ...sms, marketing: '' }, { ...sms, phone: '+1 832-555-0123' }]) assert.equal((await post('/api/sms-opt-in', fields)).status, 200, `Should be accepted: ${JSON.stringify(fields)}`);
  // Refused before anything reaches the CRM: no message type, no terms agreement, or not a US mobile number.
  received.length = 0;
  const refused = [
    { ...sms, marketing: '', transactional: '' },
    { ...sms, terms: '' },
    { ...sms, terms: 'on' },
    { ...sms, marketing: 'on', transactional: '' },
    { ...sms, phone: '' },
    { ...sms, phone: '555-0123' },
    { ...sms, phone: '(132) 555-0123' },
    { ...sms, phone: '(832) 155-0123' },
    { ...sms, phone: '2 832 555 0123' },
    { ...sms, phone: '(832) 555-01234' },
  ];
  for (const fields of refused) assert.deepEqual(await post('/api/sms-opt-in', fields), { status: 400, body: { error: 'invalid' } }, `Should be refused: ${JSON.stringify(fields)}`);
  // A filled honeypot gets a quiet "ok" and nothing is sent.
  assert.equal((await post('/api/sms-opt-in', { ...sms, website: 'spam' })).status, 200);
  assert.equal((await post('/api/quote', { ...quote, website: 'spam' })).status, 200);
  assert.equal(received.length, 0, 'Refused and spam submissions must not reach the CRM');

  // A quote request becomes a lead split into first and last name, with the rest in an escaped note.
  received.length = 0;
  const sent = await post('/api/quote', quote);
  assert.equal(sent.status, 200);
  assert.match(sent.body.reference, /^CRM-LEAD-2026-\d{5}$/);
  assert.deepEqual(received[0].body, { first_name: 'Jane', last_name: 'Q Smith', email: 'jane@example.com', mobile_no: '(832) 555-0199', status: 'New', source: 'Website' });
  assert.match(received[1].body.content, /ZIP code: 77375/);
  assert.match(received[1].body.content, /Green &lt;b&gt;pool&lt;\/b&gt;/);
  assert.equal((await post('/api/quote', { ...quote, zipCode: '7737' })).status, 400);

  // Texts are optional on the quote form. Choosing them adds the consent record as a second note on the same lead.
  assert.equal(received.length, 2, 'A quote without texts should record no consent');
  received.length = 0;
  const quoteTexts = { ...quote, transactional: 'yes', terms: 'yes' };
  const withTexts = await post('/api/quote', quoteTexts);
  assert.equal(withTexts.status, 200);
  assert.deepEqual(received.map(({ doctype }) => doctype), ['CRM Lead', 'FCRM Note', 'FCRM Note']);
  assert.equal(received[2].body.title, 'SMS opt-in consent');
  assert.equal(received[2].body.reference_docname, withTexts.body.reference);
  assert.match(received[2].body.content, /Marketing messages: no/);
  assert.match(received[2].body.content, /Transactional messages: YES/);
  assert.match(received[2].body.content, /\+18325550199/);
  received.length = 0;
  for (const fields of [{ ...quoteTexts, terms: '' }, { ...quoteTexts, phone: '555-0199' }]) assert.equal((await post('/api/quote', fields)).status, 400, `Should be refused: ${JSON.stringify(fields)}`);
  assert.equal(received.length, 0, 'Refused quotes must not reach the CRM');
  assert.equal((await post('/api/quote', { ...quote, phone: '555-0199', terms: 'yes' })).status, 200, 'A quote without texts keeps accepting any number');
  // When a note fails after the lead is saved, sending the form again finishes that lead: no second lead, no repeated note.
  for (const [title, firstTry, secondTry] of [
    ['SMS opt-in consent', ['CRM Lead', 'FCRM Note', 'FCRM Note'], ['FCRM Note']],
    ['Quote request', ['CRM Lead', 'FCRM Note'], ['FCRM Note', 'FCRM Note']],
  ]) {
    const again = { ...quoteTexts, email: `${firstTry.length}@example.com` };
    received.length = 0;
    failOnTitle = title;
    assert.deepEqual(await post('/api/quote', again), { status: 502, body: { error: 'send_failed' } });
    failOnTitle = '';
    assert.deepEqual(received.map(({ doctype }) => doctype), firstTry);
    const leadName = received[1].body.reference_docname;
    received.length = 0;
    assert.deepEqual(await post('/api/quote', again), { status: 200, body: { ok: true, reference: leadName } });
    assert.deepEqual(received.map(({ doctype }) => doctype), secondTry);
    for (const { body } of received) assert.equal(body.reference_docname, leadName);
    assert.equal(received.at(-1).body.title, 'SMS opt-in consent');
    // Once finished, the same visitor's next request is a new lead.
    received.length = 0;
    assert.equal((await post('/api/quote', again)).status, 200);
    assert.equal(received[0].doctype, 'CRM Lead');
  }
  const quoteForm = readFileSync(new URL('dist/client/contact/index.html', site), 'utf8').match(/<form class="estimate-form"[\s\S]*?<\/form>/)[0];
  const boxes = quoteForm.match(/<input[^>]*type="checkbox"[^>]*>/g);
  assert.equal(boxes.length, 3);
  for (const box of boxes) assert.doesNotMatch(box, /\b(checked|required)\b/, `A quote consent box is ticked or required: ${box}`);

  // The CRM refusing the lead or the note is an error for the visitor; so is a server without the CRM settings.
  for (const doctype of ['CRM Lead', 'FCRM Note']) {
    failOn = doctype;
    assert.deepEqual(await post('/api/sms-opt-in', sms), { status: 502, body: { error: 'send_failed' } }, `SMS: ${doctype} failure`);
    assert.deepEqual(await post('/api/quote', quote), { status: 502, body: { error: 'send_failed' } }, `Quote: ${doctype} failure`);
  }
  failOn = '';
  assert.deepEqual(await post('/api/sms-opt-in', sms, 4398), { status: 503, body: { error: 'not_configured' } });
  assert.deepEqual(await post('/api/quote', quote, 4398), { status: 503, body: { error: 'not_configured' } });

  // A pool quote becomes a lead whose note holds the answers, then one text from the Twilio number that asks for a YES.
  const pool = { firstName: 'Ana', phone: '(832) 304-1234', zip: '77375', water: 'Cloudy', page: 'https://example.com/pool-quote/?utm_source=facebook&fbclid=abc', transactional: 'yes', terms: 'yes' };
  const sendPool = (fields, port = 4395, ip = '198.51.100.1') => post('/api/pool-quote', { 'g-recaptcha-response': 'person', ...fields }, port, { 'X-Forwarded-For': ip });
  const accepted = { status: 200, body: { lead: 'saved', text: 'sent', from: '(832) 304-4099' } };
  const saved = { status: 200, body: { lead: 'saved', text: 'not_sent' } };
  const notes = () => received.filter(({ doctype }) => doctype === 'FCRM Note').map(({ body }) => body.content);
  const leads = () => received.filter(({ doctype }) => doctype === 'CRM Lead').length;
  received.length = 0;
  assert.deepEqual(await sendPool(pool), accepted);
  assert.deepEqual(received[0].body, { first_name: 'Ana', mobile_no: '+18323041234', status: 'New', source: 'Website' });
  for (const part of [/Water today: Cloudy/, /ZIP code: 77375 \(Tomball\)/, /utm_source=facebook&amp;fbclid=abc/]) assert.match(received[1].body.content, part);
  assert.equal(received[2].body.title, 'SMS opt-in consent');
  for (const part of [/\(\+18323041234\)/, /Marketing messages: no/, /Transactional messages: YES/]) assert.match(received[2].body.content, part);
  assert.equal(texts.length, 1);
  assert.equal(texts[0].url, '/2010-04-01/Accounts/AC123/Messages.json');
  assert.equal(texts[0].auth, `Basic ${btoa('AC123:token789')}`);
  assert.equal(texts[0].To, '+18323041234');
  assert.equal(texts[0].From, '+18323044099');
  assert.match(texts[0].Body, /Ana.*YES.*77375.*STOP/);
  // The same number again right away, or twice at once, gets no second text and no second lead.
  assert.deepEqual(await sendPool({ ...pool, phone: '+1 832 304 1234' }), accepted);
  assert.deepEqual(await Promise.all([1, 2].map(() => sendPool({ ...pool, phone: '8323041235' }))), [accepted, accepted]);
  assert.equal(texts.length, 2);
  assert.equal(received.length, 6);
  // Without the transactional box the lead is saved and no text goes out. A marketing opt-in is still recorded.
  const sendChoice = (fields) => sendPool(fields, 4395, '198.51.100.6');
  for (const [i, [choice, titles]] of [
    [{ terms: '' }, ['Pool quote by text', 'No text sent: call this lead']],
    [{ marketing: 'yes' }, ['Pool quote by text', 'SMS opt-in consent', 'No text sent: call this lead']],
  ].entries()) {
    received.length = texts.length = 0;
    const visitor = { ...pool, phone: `832304128${i}`, transactional: '', ...choice };
    assert.deepEqual(await sendChoice(visitor), saved);
    assert.equal(leads(), 1);
    assert.deepEqual(received.slice(1).map(({ body }) => body.title), titles);
    assert.equal(texts.length, 0);
    // Ticking the box afterwards, even twice at once, adds one consent record to the same lead and sends one text.
    const leadName = received[1].body.reference_docname;
    received.length = 0;
    const agreed = { ...visitor, transactional: 'yes', terms: 'yes' };
    assert.deepEqual(await Promise.all([1, 2].map(() => sendChoice(agreed))), [accepted, accepted]);
    assert.deepEqual(received.map(({ body }) => [body.title, body.reference_docname]), [['SMS opt-in consent', leadName], ['Text sent on a later try', leadName]]);
    assert.equal(texts.length, 1);
    // Adding or dropping marketing after the text records the new choice and sends no second text.
    received.length = 0;
    assert.deepEqual(await sendChoice({ ...agreed, marketing: i ? '' : 'yes' }), accepted);
    assert.deepEqual(received.map(({ body }) => body.title), ['SMS opt-in consent']);
    assert.equal(texts.length, 1);
  }
  // Sending again without the box after the text went out does not claim that no text was sent.
  received.length = texts.length = 0;
  const sentTo = { ...pool, phone: '8323041283' };
  assert.deepEqual(await sendChoice(sentTo), accepted);
  received.length = 0;
  assert.deepEqual(await sendChoice({ ...sentTo, transactional: '', terms: '' }), accepted);
  assert.deepEqual([received.length, texts.length], [0, 1]);
  // Requests with different boxes ticked that overlap take turns, so the lead gets one text.
  received.length = texts.length = 0;
  const overlap = { ...pool, phone: '8323041284' };
  crmDelay = 150;
  await Promise.all([{ transactional: '' }, {}, { marketing: 'yes' }].map((choice) => sendChoice({ ...overlap, ...choice })));
  crmDelay = 0;
  assert.equal(leads(), 1);
  assert.equal(texts.length, 1);
  // No text goes out until the consent record is saved; trying again adds only that record.
  received.length = texts.length = 0;
  failOnTitle = 'SMS opt-in consent';
  assert.deepEqual(await sendChoice({ ...pool, phone: '8323041282' }), { status: 502, body: { error: 'send_failed' } });
  assert.equal(texts.length, 0);
  failOnTitle = '';
  received.length = 0;
  assert.deepEqual(await sendChoice({ ...pool, phone: '8323041282' }), accepted);
  assert.deepEqual(received.map(({ body }) => body.title), ['SMS opt-in consent']);
  // Refused before anything is sent: text boxes without the terms agreement, a ZIP code off the route, an unknown water level, a bad name or a number that cannot be texted.
  received.length = texts.length = 0;
  const refusedPool = [
    { terms: '' }, { terms: '', transactional: '', marketing: 'yes' },
    { zip: '10001' }, { zip: '' }, { zip: 'toString' }, { water: '' }, { water: 'Purple' },
    { firstName: 'A' }, { firstName: 'Ana 2' }, { firstName: 'www.spam.com' }, { firstName: 'spam.com' }, { firstName: 'Ana/x' }, { firstName: 'A'.repeat(41) },
    { phone: '' }, { phone: '304-1236' }, { phone: '(800) 304-1236' }, { phone: '(832) 555-1236' }, { phone: '(132) 304-1236' }, { phone: '(911) 304-1236' }, { phone: '(832) 104-1236' }, { phone: '2222222222' },
  ];
  for (const change of refusedPool) assert.deepEqual(await sendPool({ ...pool, phone: '(832) 304-1236', ...change }), { status: 400, body: { error: 'invalid' } }, `Should be refused: ${JSON.stringify(change)}`);
  assert.equal((await sendPool({ ...pool, phone: '(832) 304-1236', website: 'spam' })).status, 200);
  assert.equal(received.length + texts.length, 0, 'Refused and spam pool quotes must not reach the CRM or Twilio');
  // A visitor who failed reCAPTCHA, has it blocked, or whom Google could not check is saved with a second note, and gets no text
  // and no consent record.
  for (const [i, token] of ['robot', ''].entries()) {
    received.length = 0;
    assert.deepEqual(await sendPool({ ...pool, phone: `832304126${i}`, 'g-recaptcha-response': token }), saved);
    assert.equal(leads(), 1);
    assert.deepEqual(received.slice(1).map(({ body }) => body.title), ['Pool quote by text', 'No text sent: call this lead']);
    assert.match(notes()[0], /may be spam/);
  }
  received.length = 0;
  captchaDown = true;
  assert.deepEqual(await sendPool({ ...pool, phone: '8323041262' }), saved);
  captchaDown = false;
  assert.equal(leads(), 1);
  assert.deepEqual(received.slice(1).map(({ body }) => body.title), ['Pool quote by text', 'No text sent: call this lead']);
  assert.equal(texts.length, 0);
  // Passing it on a later try records the consent on the same lead and sends the text. Failing it after that changes nothing.
  received.length = 0;
  const sendAgain = (token) => sendPool({ ...pool, phone: '8323041263', 'g-recaptcha-response': token }, 4395, '198.51.100.7');
  assert.deepEqual(await sendAgain('robot'), saved);
  const leadName = received[1].body.reference_docname;
  received.length = 0;
  assert.deepEqual(await sendAgain('person'), accepted);
  assert.deepEqual(received.map(({ body }) => [body.title, body.reference_docname]), [['SMS opt-in consent', leadName], ['Text sent on a later try', leadName]]);
  received.length = 0;
  for (const token of ['robot', 'person']) assert.deepEqual(await sendAgain(token), accepted);
  assert.deepEqual([received.length, texts.length], [0, 1]);
  // Requests without a passed reCAPTCHA stop being saved after ten an hour from one address, also when the check is not set up;
  // a passed one from there still is.
  for (let i = 0; i < 11; i++) assert.equal((await sendPool({ ...pool, phone: `83230470${10 + i}` }, 4394)).status, i < 10 ? 200 : 429);
  for (let i = 0; i < 11; i++) assert.equal((await sendPool({ ...pool, phone: `83230460${10 + i}`, 'g-recaptcha-response': 'robot' }, 4395, '198.51.100.4')).status, i < 10 ? 200 : 429);
  assert.deepEqual(await sendPool({ ...pool, phone: '8323046030' }, 4395, '198.51.100.4'), accepted);
  assert.deepEqual(await sendPool({ ...pool, firstName: 'J.R.', phone: '8323041241' }), accepted);
  // A corrected ZIP code is a new request, so the text names the ZIP code the visitor sees.
  assert.deepEqual(await sendPool({ ...pool, zip: '77379' }), accepted);
  assert.match(texts.at(-1).Body, /77379/);
  received.length = texts.length = 0;
  // No lead, no text. When only the note fails, the next try adds the note to the same lead. A text Twilio could not send is
  // reported as such, and the number can be tried again.
  const retry = { ...pool, phone: '(832) 304-1237' };
  failOn = 'CRM Lead';
  assert.deepEqual(await sendPool(retry), { status: 502, body: { error: 'send_failed' } });
  assert.equal(texts.length, 0);
  failOn = 'FCRM Note';
  assert.deepEqual(await sendPool(retry), { status: 502, body: { error: 'send_failed' } });
  assert.equal(texts.length, 0);
  failOn = '';
  received.length = 0;
  textError = { status: 503, code: 20503 };
  const textFailed = { status: 502, body: { error: 'text_failed' } };
  assert.deepEqual(await sendPool(retry), textFailed);
  textError = null;
  assert.deepEqual(await sendPool(retry), accepted);
  // The details, the consent record, "no text sent", then "text sent": all on the one lead.
  assert.deepEqual(received.map(({ doctype, body }) => [doctype, body.reference_docname]), new Array(4).fill(['FCRM Note', `CRM-LEAD-2026-${String(counter).padStart(5, '0')}`]));
  // Sent twice at once, both hear that the text failed, here because our own number is set up wrong. A number Twilio will not text is told apart.
  textError = { status: 400, code: 21606 };
  assert.deepEqual(await Promise.all([1, 2].map(() => sendPool({ ...retry, phone: '8323041238' }))), [textFailed, textFailed]);
  textError = { status: 400, code: 21614 };
  assert.deepEqual(await sendPool({ ...retry, phone: '8323041240' }), { status: 502, body: { error: 'text_refused' } });
  textError = null;
  // Limits: two texts a day to one number, whatever the answers, and ten an hour from one address, whatever addresses the
  // visitor claims in front of the one the proxy adds. Requests the CRM refused do not count. Over a limit, the lead is
  // still saved.
  const zips = ['77375', '77377', '77379', '77429'];
  failOn = 'CRM Lead';
  for (const zip of zips) assert.equal((await sendPool({ ...pool, zip, phone: '8323041239' }, 4395, '198.51.100.2')).status, 502);
  failOn = '';
  for (const [i, zip] of zips.entries()) assert.deepEqual(await sendPool({ ...pool, zip, phone: '8323041239' }, 4395, '198.51.100.2'), i < 2 ? accepted : saved);
  for (let i = 0; i < 11; i++) assert.deepEqual(await sendPool({ ...pool, phone: `83230450${10 + i}` }, 4395, `203.0.113.${i}, 198.51.100.3`), i < 10 ? accepted : saved);
  // Without the Twilio or reCAPTCHA settings the lead is still saved, and no text goes out. Without the CRM settings nothing can be.
  received.length = texts.length = 0;
  for (const port of [4394, 4396]) assert.deepEqual(await sendPool(retry, port, '198.51.100.5'), saved);
  assert.equal(leads(), 2);
  assert.equal(texts.length, 0);
  // Once the lead has its "no text sent" note, sending again adds nothing. While that note is missing, sending again adds it.
  received.length = 0;
  assert.deepEqual(await sendPool(retry, 4396), saved);
  assert.equal(received.length, 0);
  failOnTitle = 'No text sent';
  assert.deepEqual(await sendPool({ ...retry, phone: '8323041270' }, 4396), saved);
  failOnTitle = '';
  received.length = 0;
  assert.deepEqual(await sendPool({ ...retry, phone: '8323041270' }, 4396), saved);
  assert.deepEqual(received.map(({ doctype }) => doctype), ['FCRM Note']);
  received.length = 0;
  assert.deepEqual(await sendPool(retry, 4393), { status: 503, body: { error: 'not_configured' } });
  assert.equal(received.length + texts.length, 0);
  console.log('form checks passed');
} finally {
  configured.kill();
  unconfigured.kill();
  noTwilio.kill();
  poolServer.kill();
  noCaptcha.kill();
  noCrm.kill();
  crm.close();
  twilio.close();
  google.close();
}
