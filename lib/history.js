import { anonId } from './store.js';

// Saved searches for signed-in, verified accounts. Keyed by a hash of the account id, newest first, capped.
const KEEP = 30, TTL = 31536000;
const key = (id, salt) => 'h:' + anonId(id, salt);

export async function addHistory(store, id, entry, salt = '') {
  const list = await listHistory(store, id, salt);
  list.unshift({ t: Date.now(), ...entry });
  await store.set(key(id, salt), JSON.stringify(list.slice(0, KEEP)), TTL);
}
export async function listHistory(store, id, salt = '') {
  try { return JSON.parse((await store.get(key(id, salt))) || '[]'); } catch { return []; }
}
export const clearHistory = (store, id, salt = '') => store.set(key(id, salt), '[]', TTL);
