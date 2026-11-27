const encoder = new TextEncoder();

function toHex(bytes) {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(value = '') {
  return new Uint8Array(String(value).match(/.{2}/g)?.map((byte) => parseInt(byte, 16)) || []);
}

async function derivePinHash(pin, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 120000 }, key, 256);
  return toHex(bits);
}

export async function createPinCredential(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { pinSalt: toHex(salt), pinHash: await derivePinHash(pin, salt) };
}

export async function verifyPinCredential(pin, employee) {
  if (!employee?.pinSalt || !employee?.pinHash) return false;
  const calculated = await derivePinHash(pin, fromHex(employee.pinSalt));
  if (calculated.length !== employee.pinHash.length) return false;
  let mismatch = 0;
  for (let index = 0; index < calculated.length; index += 1) mismatch |= calculated.charCodeAt(index) ^ employee.pinHash.charCodeAt(index);
  return mismatch === 0;
}
