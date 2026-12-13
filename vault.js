// Evaluation data is encrypted with a key that only the chair's passcode (or the recovery key) can unlock.
// Stored shape: { salt, wrapP, ivP, saltR, wrapR, ivR, iv, ct } as base64 strings.
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));

async function kek(secret, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function wrap(secret, raw) {
  const salt = rand(16), iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kek(secret, salt), raw);
  return { salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}
async function unwrap(secret, w) {
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(w.iv) }, await kek(secret, unb64(w.salt)), unb64(w.ct));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
}
export function recoveryKey() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...rand(20)].map(x => abc[x % 32]).join('').match(/.{5}/g).join('-');
}
// Create a vault: returns { vault, key }.
export async function create(passcode, recovery, data) {
  const raw = rand(32);
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', true, ['encrypt', 'decrypt']);
  const vault = { byPass: await wrap(passcode, raw), byRecovery: await wrap(recovery.replace(/-/g, ''), raw) };
  return { vault: await seal(vault, key, data), key };
}
export async function open(vault, secret, isRecovery = false) {
  const key = await unwrap(isRecovery ? secret.replace(/-/g, '').toUpperCase() : secret, isRecovery ? vault.byRecovery : vault.byPass);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(vault.iv) }, key, unb64(vault.ct));
  return { key, data: JSON.parse(dec.decode(pt)) };
}
export async function seal(vault, key, data) {
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(data)));
  return { ...vault, iv: b64(iv), ct: b64(ct) };
}
export async function changePasscode(vault, key, passcode) {
  const raw = await crypto.subtle.exportKey('raw', key);
  return { ...vault, byPass: await wrap(passcode, raw) };
}
