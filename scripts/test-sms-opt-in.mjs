import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Runs the built server (run `npm run build` first) and checks what /api/sms-opt-in accepts. SMTP is left unset, so a sign-up
// that passes every check stops at 503 "not_configured" instead of sending mail.
const site = new URL('../', import.meta.url);
const port = 4399;
const env = { ...process.env, HOST: '127.0.0.1', PORT: String(port) };
for (const name of ['SMTP_USER', 'SMTP_TOKEN', 'LEAD_TO', 'RECAPTCHA_SECRET']) delete env[name];
const server = spawn(process.execPath, ['server.mjs'], { cwd: site, env, stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((resolve, reject) => {
  server.stdout.on('data', (chunk) => String(chunk).includes('listening') && resolve());
  server.on('exit', (code) => reject(new Error(`server exited (${code})`)));
});

const post = async (fields) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  const res = await fetch(`http://127.0.0.1:${port}/api/sms-opt-in`, { method: 'POST', body });
  return { status: res.status, body: await res.json() };
};
const valid = { phone: '(832) 555-0123', marketing: 'yes', transactional: 'yes', terms: 'yes' };

try {
  // The form on the page sends exactly the fields the endpoint reads, and no box starts checked.
  const html = readFileSync(new URL('dist/client/sms-opt-in/index.html', site), 'utf8');
  const form = html.match(/<form class="estimate-form sms-form"[\s\S]*?<\/form>/)[0];
  assert.deepEqual([...form.matchAll(/\bname="([^"]+)"/g)].map((m) => m[1]).sort((a, b) => a.localeCompare(b)), ['marketing', 'phone', 'terms', 'transactional', 'website']);
  for (const [box] of form.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)) assert.doesNotMatch(box, /\bchecked\b/, `A consent box starts checked: ${box}`);

  // Accepted: either message type alone, or both, with a 10-digit number or one with a leading 1.
  for (const fields of [valid, { ...valid, transactional: '' }, { ...valid, marketing: '' }, { ...valid, phone: '+1 832-555-0123' }]) {
    assert.deepEqual(await post(fields), { status: 503, body: { error: 'not_configured' } }, `Should pass validation: ${JSON.stringify(fields)}`);
  }
  // Refused: no message type, no terms agreement, or a number that cannot be a US mobile number.
  const refused = [
    { ...valid, marketing: '', transactional: '' },
    { ...valid, terms: '' },
    { ...valid, terms: 'on' },
    { ...valid, marketing: 'on', transactional: '' },
    { ...valid, phone: '' },
    { ...valid, phone: '555-0123' },
    { ...valid, phone: '(132) 555-0123' },
    { ...valid, phone: '(832) 155-0123' },
    { ...valid, phone: '2 832 555 0123' },
    { ...valid, phone: '(832) 555-01234' },
  ];
  for (const fields of refused) assert.deepEqual(await post(fields), { status: 400, body: { error: 'invalid' } }, `Should be refused: ${JSON.stringify(fields)}`);
  // A filled honeypot gets a quiet "ok" and nothing else happens.
  assert.equal((await post({ ...valid, website: 'spam' })).status, 200);
  // A body that is not form data is a bad request.
  const res = await fetch(`http://127.0.0.1:${port}/api/sms-opt-in`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 400);
  console.log('sms opt-in checks passed');
} finally {
  server.kill();
}
