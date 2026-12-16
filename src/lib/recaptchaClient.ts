// Browser side of reCAPTCHA v3, shared by the site's forms. Google's script loads the first time someone uses a form, so it
// costs nothing for visitors who never do. If it cannot load (blocked by an extension, offline) the token is empty and the
// server decides what to do.
let recaptchaScript: Promise<void> | null = null;
export const loadRecaptcha = (key: string) => (recaptchaScript ??= new Promise<void>((resolve) => {
  const tag = document.createElement('script');
  tag.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(key)}`;
  tag.async = true;
  tag.onload = () => resolve();
  tag.onerror = () => resolve();
  document.head.append(tag);
}));
export const recaptchaToken = async (key: string, action: string) => {
  await loadRecaptcha(key);
  const grecaptcha = (window as unknown as { grecaptcha?: { ready(cb: () => void): void; execute(key: string, options: { action: string }): Promise<string> } }).grecaptcha;
  if (!grecaptcha) return '';
  const token = new Promise<string>((resolve) => grecaptcha.ready(() => grecaptcha.execute(key, { action }).then(resolve, () => resolve(''))));
  return Promise.race([token, new Promise<string>((resolve) => setTimeout(() => resolve(''), 6000))]);
};
