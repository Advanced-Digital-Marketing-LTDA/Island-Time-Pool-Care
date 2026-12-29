// A US mobile number as ten digits, with or without the leading 1. Anything else is not a number we can text.
// In its own file so the forms can use it in the browser without loading the site settings.
export const usMobile = (value: string) => {
  const digits = value.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(ten) ? ten : null;
};
