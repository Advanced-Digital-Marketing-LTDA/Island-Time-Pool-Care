// Sends one text message through Twilio. Settings are Coolify runtime variables: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and
// TWILIO_FROM_NUMBER (the sending number, like +18325550123, registered for A2P 10DLC).
export const smsSettings = () => {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER } = process.env;
  return TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_FROM_NUMBER
    ? { sid: TWILIO_ACCOUNT_SID, token: TWILIO_AUTH_TOKEN, from: TWILIO_FROM_NUMBER }
    : null;
};

// Twilio's error codes about the visitor's number: not valid, replied STOP, not a mobile number.
const NUMBER_ERRORS = new Set([21211, 21610, 21614]);

// 'refused' is a number Twilio will not text. 'failed' is anything that can work on another try: Twilio is down, busy or set up
// wrong on our side.
export async function sendSms({ sid, token, from }: NonNullable<ReturnType<typeof smsSettings>>, to: string, body: string): Promise<'sent' | 'refused' | 'failed'> {
  try {
    // TWILIO_API_URL exists only so sending can be tested without Twilio.
    const res = await fetch(new URL(`/2010-04-01/Accounts/${sid}/Messages.json`, process.env.TWILIO_API_URL || 'https://api.twilio.com'), {
      method: 'POST',
      headers: { Authorization: 'Basic ' + btoa(`${sid}:${token}`) },
      body: new URLSearchParams({ To: to, From: from, Body: body }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return 'sent';
    // Log Twilio's error code only: its message can repeat the visitor's number.
    const error = (await res.json().catch(() => null)) as { code?: number } | null;
    console.error('Pool quote: Twilio did not send the text: HTTP', res.status, error?.code ?? '');
    return NUMBER_ERRORS.has(error?.code ?? 0) ? 'refused' : 'failed';
  } catch (err) {
    console.error('Pool quote: Twilio could not be reached:', err instanceof Error ? err.message : 'unknown error');
    return 'failed';
  }
}
