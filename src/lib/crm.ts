// Sends website leads to Frappe CRM through its REST API: one CRM Lead, plus a note on that lead holding the details that
// have no lead field (the message, the ZIP code, an SMS consent record). Settings are Coolify runtime variables:
// FRAPPE_URL (the CRM's https address), FRAPPE_API_KEY and FRAPPE_API_SECRET (from an API user's "Generate Keys").
export interface CrmLead {
  first_name: string;
  last_name?: string;
  email?: string;
  mobile_no?: string;
}

// After a failure, `lead` is the lead that was created before its note failed, or empty.
type Result = { ok: true; lead: string } | { ok: false; error: 'not_configured' | 'failed'; lead: string };

// `existing` is a lead from an earlier try whose note failed: it gets the note, and no second lead is made.
export async function sendToCrm(logLabel: string, lead: CrmLead, note: { title: string; lines: string[] }, existing = ''): Promise<Result> {
  const { FRAPPE_URL, FRAPPE_API_KEY, FRAPPE_API_SECRET } = process.env;
  if (!FRAPPE_URL || !FRAPPE_API_KEY || !FRAPPE_API_SECRET) {
    console.error(`${logLabel}: FRAPPE_URL, FRAPPE_API_KEY and FRAPPE_API_SECRET must be set`);
    return { ok: false, error: 'not_configured', lead: '' };
  }
  const create = async (doctype: string, doc: object) => {
    const res = await fetch(new URL(`/api/resource/${encodeURIComponent(doctype)}`, FRAPPE_URL), {
      method: 'POST',
      headers: { Authorization: `token ${FRAPPE_API_KEY}:${FRAPPE_API_SECRET}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(doc),
      signal: AbortSignal.timeout(10_000),
    });
    // Log what Frappe said went wrong (status and its exception type), never the visitor's details.
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { exc_type?: string } | null;
      throw new Error(`${doctype}: HTTP ${res.status} ${body?.exc_type ?? ''}`.trim());
    }
    return ((await res.json()) as { data: { name: string } }).data.name;
  };
  let name = existing;
  try {
    if (!name) name = await create('CRM Lead', { ...lead, status: 'New', source: 'Website' });
    const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    await create('FCRM Note', {
      title: note.title,
      content: note.lines.map((line) => `<p>${escape(line) || '<br>'}</p>`).join(''),
      reference_doctype: 'CRM Lead',
      reference_docname: name,
    });
    return { ok: true, lead: name };
  } catch (err) {
    const what = name ? `lead ${name} exists but its note failed` : 'lead was not created';
    console.error(`${logLabel}: Frappe CRM ${what}:`, err instanceof Error ? err.message : 'unknown error');
    return { ok: false, error: 'failed', lead: name };
  }
}
