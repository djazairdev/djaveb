import { z } from 'zod';

/** Returns the dedicated SMS payload key only when it meets the minimum secret length. */
export const readDemoSmsEncryptionKey = (environment: { DEMO_SMS_ENCRYPTION_KEY?: string }): string | null =>
  environment.DEMO_SMS_ENCRYPTION_KEY && environment.DEMO_SMS_ENCRYPTION_KEY.length >= 32
    ? environment.DEMO_SMS_ENCRYPTION_KEY
    : null;

const demoSmsPayloadSchema = z.object({
  destination: z.string().regex(/^\+213[567][0-9]{8}$/),
  code: z.string().regex(/^[0-9]{6}$/),
  expiresAt: z.number().int().positive().safe(),
}).strict();

export type DemoSmsPayload = z.infer<typeof demoSmsPayloadSchema>;

const smsKeySalt = new TextEncoder().encode('djaveb:demo-sms:v1');

const getEncryptionKey = async (secret: string, usage: KeyUsage[]): Promise<CryptoKey> => {
  const secretKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: smsKeySalt,
    info: new TextEncoder().encode('otp-delivery'),
  }, secretKey, { name: 'AES-GCM', length: 256 }, false, usage);
};

export const encryptDemoSmsPayload = async (secret: string, payload: DemoSmsPayload): Promise<string> => {
  const validated = demoSmsPayloadSchema.parse(payload);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await getEncryptionKey(secret, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key,
    new TextEncoder().encode(JSON.stringify(validated)));
  const bytes = new Uint8Array(nonce.length + ciphertext.byteLength);
  bytes.set(nonce);
  bytes.set(new Uint8Array(ciphertext), nonce.length);
  return btoa(String.fromCharCode(...bytes));
};

export const decryptDemoSmsPayload = async (secret: string, encoded: string): Promise<DemoSmsPayload> => {
  try {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    if (bytes.length < 29 || bytes.length > 512) throw new Error('invalid');
    const key = await getEncryptionKey(secret, ['decrypt']);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    const payload: unknown = JSON.parse(new TextDecoder().decode(plaintext));
    return demoSmsPayloadSchema.parse(payload);
  } catch {
    throw new Error('DEMO_SMS_PAYLOAD_INVALID');
  }
};

export const hashDemoSmsValue = async (secret: string, value: string): Promise<string> => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};
