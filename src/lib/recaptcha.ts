// reCAPTCHA v3 gives each visit a score from 0 (bot) to 1 (person); anything under this is turned away.
const MIN_SCORE = 0.5;

// 'rejected' only for a token Google says is bad, a low score or a token made for another form. If Google cannot be reached,
// or our own secret is wrong, the answer is 'unchecked' (and the log says so). The quote and SMS sign-up forms let that through, since
// losing a real lead costs more than one spam message; the pool quote route does not, because it sends a text. `form` names the form in the log and is the action its script asked Google for.
export async function recaptcha(secret: string, token: string, form: string, logLabel: string): Promise<'ok' | 'rejected' | 'unchecked'> {
  if (!token) {
    console.error(`${logLabel}: reCAPTCHA token missing`);
    return 'rejected';
  }
  try {
    // RECAPTCHA_VERIFY_URL exists only so the checks can be tested without Google.
    const res = await fetch(process.env.RECAPTCHA_VERIFY_URL || 'https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { success?: boolean; score?: number; action?: string; 'error-codes'?: string[] };
    const codes = data['error-codes'] ?? [];
    if (!data.success) {
      if (codes.some((c) => c === 'invalid-input-secret' || c === 'missing-input-secret')) {
        console.error(`${logLabel}: RECAPTCHA_SECRET is wrong, so reCAPTCHA is not being checked:`, codes.join(','));
        return 'unchecked';
      }
      console.error(`${logLabel}: reCAPTCHA rejected`, codes.join(','));
      return 'rejected';
    }
    if (data.action !== form || (data.score ?? 0) < MIN_SCORE) {
      console.error(`${logLabel}: reCAPTCHA low score`, data.score ?? 'none', data.action ?? 'no action');
      return 'rejected';
    }
    return 'ok';
  } catch (err) {
    console.error(`${logLabel}: reCAPTCHA could not be checked:`, err instanceof Error ? err.message : 'unknown error');
    return 'unchecked';
  }
}
