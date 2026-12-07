// Keep offline phone numbers out of plaintext browser storage. The key stays in
// this browser profile and is never sent with the score.
let keyPromise;
function deviceKey() {
  if (keyPromise) return keyPromise;
  keyPromise = (async () => {
    const candidate = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('ds-xmas-device', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('keys');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('keys', 'readwrite');
        const store = tx.objectStore('keys');
        const get = store.get('phone');
        let key;
        get.onsuccess = () => {
          key = get.result || candidate;
          if (!get.result) store.add(key, 'phone');
        };
        tx.oncomplete = () => { db.close(); resolve(key); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  })().catch(error => { keyPromise = undefined; throw error; });
  return keyPromise;
}
export async function sealPhone(phone, scope, key = deviceKey()) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const algorithm = { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(scope) };
  const bytes = await crypto.subtle.encrypt(algorithm, await key, new TextEncoder().encode(phone));
  return { iv: [...iv], bytes: [...new Uint8Array(bytes)] };
}
export async function unsealPhone(contact, scope, key = deviceKey()) {
  const algorithm = { name: 'AES-GCM', iv: Uint8Array.from(contact.iv), additionalData: new TextEncoder().encode(scope) };
  return new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, await key, Uint8Array.from(contact.bytes)));
}
