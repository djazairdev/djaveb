import { parseMoneyInput } from '@djaveb/core';

let turnstileScriptPromise;

export const moneyFromMajorText = (text, currency) => {
  const money = parseMoneyInput(text, currency);
  if (money.amount_minor < 0 || money.amount_minor > 100_000_000) throw new RangeError('Money input exceeds the order limit.');
  return money;
};

export const loadTurnstile = () => {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not initialize.'));
      script.onerror = () => reject(new Error('Turnstile could not be loaded.'));
      document.head.append(script);
    });
  }
  return turnstileScriptPromise;
};
