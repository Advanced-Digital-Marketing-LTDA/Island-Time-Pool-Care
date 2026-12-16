import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

// Runs the built server (run `npm run build` first) against a stand-in Frappe CRM and checks what /api/quote and
// /api/sms-opt-in accept, what they send to the CRM, and that a CRM failure reaches the visitor as an error.
const site = new URL('../', import.meta.url);

// The stand-in CRM records each request. `failOn` names a doctype it refuses, to test failures.
const received = [];
let failOn = '';
let counter = 0;
const crm = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    const doctype = decodeURIComponent(req.url.replace('/api/resource/', ''));
    received.push({ method: req.method, doctype, auth: req.headers.authorization, body: JSON.parse(raw) });
    res.setHeader('Content-Type', 'application/json');
    if (doctype === failOn) return res.writeHead(417).end(JSON.stringify({ exc_type: 'ValidationError' }));
    res.end(JSON.stringify({ data: { name: doctype === 'CRM Lead' ? `CRM-LEAD-2026-${String(++counter).padStart(5, '0')}` : 'note-1' } }));
  });
});
await new Promise((resolve) => crm.listen(0, '127.0.0.1', resolve));

const start = async (port, extra) => {
  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(port), ...extra };
  for (const name of ['RECAPTCHA_SECRET', ...Object.keys(extra).filter((key) => extra[key] === undefined)]) delete env[name];
  const server = spawn(process.execPath, ['server.mjs'], { cwd: site, env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => String(chunk).includes('listening') && resolve());
    server.on('exit', (code) => reject(new Error(`server exited (${code})`)));
  });
  return server;
};
const crmEnv = { FRAPPE_URL: `http://127.0.0.1:${crm.address().port}`, FRAPPE_API_KEY: 'key123', FRAPPE_API_SECRET: 'secret456' };
const configured = await start(4399, crmEnv);
const unconfigured = await start(4398, { FRAPPE_URL: undefined, FRAPPE_API_KEY: undefined, FRAPPE_API_SECRET: undefined });

const post = async (path, fields, port = 4399) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', body });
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

  // The CRM refusing the lead or the note is an error for the visitor; so is a server without the CRM settings.
  for (const doctype of ['CRM Lead', 'FCRM Note']) {
    failOn = doctype;
    assert.deepEqual(await post('/api/sms-opt-in', sms), { status: 502, body: { error: 'send_failed' } }, `SMS: ${doctype} failure`);
    assert.deepEqual(await post('/api/quote', quote), { status: 502, body: { error: 'send_failed' } }, `Quote: ${doctype} failure`);
  }
  failOn = '';
  assert.deepEqual(await post('/api/sms-opt-in', sms, 4398), { status: 503, body: { error: 'not_configured' } });
  assert.deepEqual(await post('/api/quote', quote, 4398), { status: 503, body: { error: 'not_configured' } });
  console.log('form checks passed');
} finally {
  configured.kill();
  unconfigured.kill();
  crm.close();
}
