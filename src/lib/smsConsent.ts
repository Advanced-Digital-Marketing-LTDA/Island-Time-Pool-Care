import { settings } from './content';

// The wording of the SMS sign-up form. The form shows it and /api/sms-opt-in copies it into each consent record, so the
// record always holds the exact text the person agreed to.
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

// A US mobile number as ten digits, with or without the leading 1. Anything else is not a number we can text.
export const usMobile = (value: string) => {
  const digits = value.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(ten) ? ten : null;
};
