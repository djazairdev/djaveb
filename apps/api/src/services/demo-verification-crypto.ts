import { hashDemoSmsValue } from './demo-sms-payload.ts';

const destinationSchema = /^[+]213[567][0-9]{8}$/;
const encryptionSalt = new TextEncoder().encode('djaveb:demo-verification:v1');

const getDestinationKey = async (secret: string, usages: KeyUsage[]): Promise<CryptoKey> => {
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: encryptionSalt,
    info: new TextEncoder().encode('destination'),
  }, baseKey, { name: 'AES-GCM', length: 256 }, false, usages);
};

export const createDemoVerificationGrant = async (secret: string, idempotencyKey: string): Promise<string> => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key,
    new TextEncoder().encode(`djaveb:demo-verification-grant:v1:${idempotencyKey}`)));
  return btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

export const hashDemoVerificationValue = (secret: string, value: string): Promise<string> =>
  hashDemoSmsValue(secret, `djaveb:demo-verification:v1:${value}`);

export const matchesDemoVerificationHash = (storedHash: string, submittedHash: string): boolean => {
  let difference = storedHash.length ^ submittedHash.length;
  const length = Math.max(storedHash.length, submittedHash.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (storedHash.charCodeAt(index) || 0) ^ (submittedHash.charCodeAt(index) || 0);
  }
  return difference === 0;
};

export const generateDemoVerificationCode = (): string => {
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  const sample = new Uint32Array(1);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return String(sample[0] % 1_000_000).padStart(6, '0');
};

export const encryptDemoVerificationDestination = async (secret: string, destination: string): Promise<string> => {
  if (!destinationSchema.test(destination)) throw new Error('DEMO_VERIFICATION_DESTINATION_INVALID');
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await getDestinationKey(secret, ['encrypt']);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, new TextEncoder().encode(destination));
  const bytes = new Uint8Array(nonce.length + encrypted.byteLength);
  bytes.set(nonce);
  bytes.set(new Uint8Array(encrypted), nonce.length);
  return btoa(String.fromCharCode(...bytes));
};

export const decryptDemoVerificationDestination = async (secret: string, ciphertext: string): Promise<string> => {
  try {
    const bytes = Uint8Array.from(atob(ciphertext), (character) => character.charCodeAt(0));
    if (bytes.length < 29 || bytes.length > 256) throw new Error('invalid');
    const key = await getDestinationKey(secret, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    const destination = new TextDecoder().decode(plaintext);
    if (!destinationSchema.test(destination)) throw new Error('invalid');
    return destination;
  } catch {
    throw new Error('DEMO_VERIFICATION_DESTINATION_UNAVAILABLE');
  }
};
