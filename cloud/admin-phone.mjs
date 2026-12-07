import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

// Only the Worker holds the key. Bind each encrypted number to its player and environment.
export function adminPhoneStorage(secret, environment) {
  let key;
  const getKey = () => key ??= createHmac('sha256', secret).update('admin-phone:v1:' + environment).digest();
  return {
    seal(number, playerId) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
      cipher.setAAD(Buffer.from(playerId));
      const bytes = Buffer.concat([cipher.update(number, 'utf8'), cipher.final()]);
      return 'v1.' + Buffer.concat([iv, bytes, cipher.getAuthTag()]).toString('base64url');
    },
    open(value, playerId) {
      if (typeof value !== 'string' || !value.startsWith('v1.')) return null;
      try {
        const bytes = Buffer.from(value.slice(3), 'base64url');
        const cipher = createDecipheriv('aes-256-gcm', getKey(), bytes.subarray(0, 12));
        cipher.setAAD(Buffer.from(playerId));
        cipher.setAuthTag(bytes.subarray(-16));
        return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8');
      } catch { return null; }
    },
  };
}
