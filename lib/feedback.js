import { anonId } from './store.js';

// Real ratings only: one per verified (Google) account, stored as counts, never as text we would have to moderate.
// The badge stays hidden until there are enough real ratings that an average means something.
export async function rate(store, email, stars, salt = '') {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw Object.assign(new Error('Pick 1 to 5 stars'), { status: 400 });
  const key = 'fb:u:' + anonId(email, salt);
  if (await store.get(key)) throw Object.assign(new Error('You already rated Landed. Thank you.'), { status: 409 });
  await store.set(key, '1', 31536000);
  await store.incrby('fb:count', 1);
  await store.incrby('fb:sum', stars);
}

export async function summary(store, min = 10) {
  const count = Number(await store.get('fb:count')) || 0;
  if (count < min) return null;
  const sum = Number(await store.get('fb:sum')) || 0;
  return { avg: Math.round((sum / count) * 10) / 10, count };
}
