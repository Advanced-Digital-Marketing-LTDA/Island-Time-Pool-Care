import content from '../../content/pool-quote.json';

// The text-message quote page (/pool-quote/): its facts, and the checks its form and /api/pool-quote share.
export const poolQuote = content;
export const serviceZips: Record<string, string> = content.serviceZips;

export const consentText = (business: string) =>
  `By tapping “Text me my price” you agree to receive texts about this quote from ${business}. Msg & data rates may apply. Reply STOP to opt out or HELP for help.`;

const tollFree = new Set(['800', '833', '844', '855', '866', '877', '880', '881', '882', '888']);

// What is wrong with a first name or mobile number, in words for the visitor; an empty string means it is fine.
// The name goes into the text, so a web address (letters right after a dot) is refused; "J.R." is fine.
export const nameProblem = (value: string) => {
  const name = value.trim();
  if (name.length > 40) return 'Please enter your first name only.';
  return name.length >= 2 && /^\p{L}[\p{L}'’.\- ]*$/u.test(name) && !/\.\p{L}{2}/u.test(name) ? '' : 'Please enter your first name.';
};

export const tenDigits = (value: string) => value.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

export const mobileProblem = (value: string) => {
  const digits = tenDigits(value);
  if (digits.length !== 10) return 'Please enter a 10-digit mobile number.';
  const area = digits.slice(0, 3);
  const exchange = digits.slice(3, 6);
  if (/^[01]|^.11/.test(area)) return 'That area code isn’t valid.';
  if (tollFree.has(area)) return 'Please use a mobile number, not a toll-free number.';
  if (/^[01]|^.11/.test(exchange)) return 'That number isn’t valid.';
  if (exchange === '555' || /^(\d)\1{6}$/.test(digits.slice(3)) || digits === '9876543210') return 'Please enter a real mobile number.';
  return '';
};

// Formats a number while it is typed: (832) 304-4099.
export const formatMobile = (value: string) => {
  const d = tenDigits(value).slice(0, 10);
  if (d.length <= 3) return d;
  return d.length <= 6 ? `(${d.slice(0, 3)}) ${d.slice(3)}` : `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
};
