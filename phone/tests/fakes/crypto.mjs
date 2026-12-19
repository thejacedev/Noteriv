// WebCrypto stand-in with the Expo API and real AES-GCM authentication.
import { webcrypto } from 'node:crypto';
const { subtle } = webcrypto;
export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' };
export const digest = (algorithm, bytes) => subtle.digest(algorithm, bytes);
export const AESKeySize = { AES256: 256 };
export const AESEncryptionKey = {
  async generate(length) {
    const key = await subtle.generateKey({ name: 'AES-GCM', length }, true, ['encrypt', 'decrypt']);
    return { encoded: async encoding => Buffer.from(await subtle.exportKey('raw', key)).toString(encoding) };
  },
  import: (key, format) => subtle.importKey('raw', Buffer.from(key, format), 'AES-GCM', false, ['encrypt', 'decrypt']),
};
export const AESSealedData = { fromCombined: bytes => bytes };
export async function aesEncryptAsync(bytes, key, { additionalData, nonce }) {
  const iv = webcrypto.getRandomValues(new Uint8Array(nonce.length));
  const ciphertext = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes);
  return { combined: async () => Buffer.concat([iv, new Uint8Array(ciphertext)]) };
}
export async function aesDecryptAsync(data, key, { additionalData }) {
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12), additionalData }, key, data.slice(12));
  return new Uint8Array(plain);
}
