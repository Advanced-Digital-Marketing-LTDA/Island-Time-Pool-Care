import { settings } from './content';

// The SMS consent wording. The sign-up form, the quote form and the pool quote page show it, and consentNote copies it into each consent record,
// so the record always holds the exact text the person agreed to.
const { name, phone } = settings;
export const smsConsent = {
  marketing: {
    title: 'Marketing messages',
    text: `Promotions, special offers and seasonal pool care reminders from ${name}. Frequency varies (approx. 4–6 msgs/month).`,
  },
  transactional: {
    title: 'Transactional messages',
    text: `Service visit reminders and updates, replies to your quote requests, and account notices from ${name}. Frequency depends on your activity.`,
  },
  terms: 'I have read and agree to the Terms of Service and Privacy Policy.',
  submit: 'Yes, Sign Me Up!',
  rates: 'Msg & data rates may apply. Message frequency varies by subscription type. You are not required to consent as a condition of purchase.',
  stopHelp: `Reply STOP to opt out of any or all messages at any time. Reply HELP for help, or contact us at ${phone} or justin@islandtimepoolcare.com.`,
  confirmation: `Thanks. We received your sign-up for text messages from ${name}, for the message types you chose. Reply STOP to opt out or HELP for help at any time.`,
};

interface Consent { phone: string; marketing: boolean; transactional: boolean; request: Request; clientAddress: string }

// The CRM note that proves the opt-in: the time, the number (ten digits), each choice and the exact wording shown.
export const consentNote = ({ phone: digits, marketing, transactional, request, clientAddress }: Consent) => ({
  title: 'SMS opt-in consent',
  lines: [
    `Received: ${new Date().toISOString()}`,
    `Mobile number: ${formatMobile(digits)} (+1${digits})`,
    `Marketing messages: ${marketing ? 'YES' : 'no'}`,
    `Transactional messages: ${transactional ? 'YES' : 'no'}`,
    `Agreed to Terms of Service and Privacy Policy: YES`,
    `Page: ${request.headers.get('referer') ?? '(not sent)'}`,
    `IP address: ${request.headers.get('x-forwarded-for')?.split(',')[0].trim() || clientAddress}`,
    `Browser: ${request.headers.get('user-agent') ?? '(not sent)'}`,
    '',
    'Wording shown on the form:',
    `[${marketing ? 'x' : ' '}] ${smsConsent.marketing.title}: ${smsConsent.marketing.text}`,
    `[${transactional ? 'x' : ' '}] ${smsConsent.transactional.title}: ${smsConsent.transactional.text}`,
    `[x] ${smsConsent.terms}`,
    smsConsent.rates,
    smsConsent.stopHelp,
  ],
});

export const formatMobile = (digits: string) => `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
