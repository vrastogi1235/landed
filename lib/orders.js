// Orders dashboard and saved addresses. Stored in the owner's Supabase project, called with the SIGNED-IN USER'S OWN token,
// so row-level security (docs/supabase-orders.sql) is what keeps one account from reading another's rows. The server only validates
// and forwards. Landed does not place orders for anyone: a user records an order they placed on a seller's site, and the status
// timeline is what the user (or the carrier's own tracking page) says, never something Landed invents.

export const STATUSES = ['planned', 'placed', 'shipped', 'out_for_delivery', 'delivered', 'problem', 'cancelled'];
export const ORDER_LABEL = { planned: 'Planned', placed: 'Order placed', shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', problem: 'Problem', cancelled: 'Cancelled' };

// Carrier tracking pages. A tracking number is only ever put into the carrier's own URL, never fetched by Landed.
export const CARRIERS = {
  dhl: { name: 'DHL', url: 'https://www.dhl.com/global-en/home/tracking.html?tracking-id={n}' },
  fedex: { name: 'FedEx', url: 'https://www.fedex.com/fedextrack/?trknbr={n}' },
  ups: { name: 'UPS', url: 'https://www.ups.com/track?tracknum={n}' },
  usps: { name: 'USPS', url: 'https://tools.usps.com/go/TrackConfirmAction?tLabels={n}' },
  royalmail: { name: 'Royal Mail', url: 'https://www.royalmail.com/track-your-item#/tracking-results/{n}' },
  indiapost: { name: 'India Post', url: 'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx' },
  delhivery: { name: 'Delhivery', url: 'https://www.delhivery.com/track-v2/package/{n}' },
  bluedart: { name: 'Blue Dart', url: 'https://www.bluedart.com/tracking' },
  aramex: { name: 'Aramex', url: 'https://www.aramex.com/track/results?ShipmentNumber={n}' },
  other: { name: 'Other', url: null },
};
const TRACK_RE = /^[A-Za-z0-9\-]{5,40}$/;
export const trackingUrl = (carrier, no) => { const c = CARRIERS[carrier]; return c?.url && TRACK_RE.test(no || '') ? c.url.replace('{n}', encodeURIComponent(no)) : null; };

const str = (v, max, name, { required = false } = {}) => {
  const s = v == null ? '' : String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (required && !s) throw Object.assign(new Error(`${name} is required`), { status: 400 });
  if (s.length > max) throw Object.assign(new Error(`${name} is too long (max ${max} characters)`), { status: 400 });
  return s || null;
};
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cur = /^[A-Z]{3}$/, country = /^[A-Z]{2}$/;

export function cleanOrder(b, { partial = false } = {}) {
  const o = {};
  const set = (k, v) => { if (v !== undefined) o[k] = v; };
  if (!partial || b.title !== undefined) set('title', str(b.title, 200, 'Product name', { required: true }));
  if (!partial || b.seller !== undefined) set('seller', str(b.seller, 120, 'Seller'));
  if (b.url !== undefined) { // https only: this link is shown back to the user and opened, so no javascript: or data: URLs
    const u = str(b.url, 1000, 'Link');
    if (u && !/^https:\/\/[^\s]+$/i.test(u)) throw bad('The link must start with https://');
    set('url', u);
  }
  if (b.landed_total !== undefined && b.landed_total !== null && b.landed_total !== '') {
    const n = Number(b.landed_total); if (!Number.isFinite(n) || n < 0 || n > 1e9) throw bad('Total must be a positive number');
    set('landed_total', Math.round(n * 100) / 100);
  }
  if (b.currency !== undefined) { const c = String(b.currency || '').toUpperCase(); if (c && !cur.test(c)) throw bad('Currency must be a 3-letter code'); set('currency', c || null); }
  if (b.dest !== undefined) { const c = String(b.dest || '').toUpperCase(); if (c && !country.test(c)) throw bad('Country must be a 2-letter code'); set('dest', c || null); }
  if (b.order_ref !== undefined) set('order_ref', str(b.order_ref, 80, 'Order number'));
  if (b.notes !== undefined) set('notes', str(b.notes, 500, 'Notes'));
  if (b.status !== undefined) { if (!STATUSES.includes(b.status)) throw bad('Unknown status'); set('status', b.status); }
  if (b.carrier !== undefined) { if (b.carrier && !CARRIERS[b.carrier]) throw bad('Unknown carrier'); set('carrier', b.carrier || null); }
  if (b.tracking_no !== undefined) { const t = str(b.tracking_no, 40, 'Tracking number'); if (t && !TRACK_RE.test(t)) throw bad('Tracking numbers use letters, digits and dashes only'); set('tracking_no', t); }
  if (b.address_id !== undefined) { if (b.address_id && !UUID.test(b.address_id)) throw bad('Bad address'); set('address_id', b.address_id || null); }
  return o;
}

export function cleanAddress(b) {
  const a = {
    label: str(b.label, 40, 'Label') || 'Home',
    name: str(b.name, 100, 'Full name', { required: true }),
    line1: str(b.line1, 150, 'Address line 1', { required: true }),
    line2: str(b.line2, 150, 'Address line 2'),
    city: str(b.city, 80, 'City', { required: true }),
    region: str(b.region, 80, 'State or region'),
    postal: str(b.postal, 20, 'Postcode', { required: true }),
    country: String(b.country || '').toUpperCase(),
    phone: str(b.phone, 25, 'Phone'),
  };
  if (!country.test(a.country)) throw bad('Country must be a 2-letter code, like IN or GB');
  if (a.phone && !/^[0-9+()\-\s]{6,25}$/.test(a.phone)) throw bad('Phone looks wrong');
  return a;
}

// ---- Supabase REST with the user's own token (RLS decides what they can see) ----
const enabled = (env) => !!(env.SUPABASE_URL && env.SUPABASE_ANON_KEY);
async function sb(env, token, method, path, payload, prefer) {
  if (!enabled(env)) throw bad('Orders need the account database, which is not switched on yet.', 503);
  const r = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/' + path, {
    method,
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(prefer ? { prefer } : {}) },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await r.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (!r.ok) {
    if (r.status === 404 || j?.code === '42P01' || j?.code === 'PGRST205') throw bad('The orders tables are not set up yet. Run docs/supabase-orders.sql once in your Supabase project.', 503);
    if (r.status === 401 || r.status === 403) throw bad('Please sign in again.', 401);
    throw bad('Could not save that right now.', 502); // the raw database message never goes to the browser
  }
  return j;
}
const withTrack = (o) => ({ ...o, label: ORDER_LABEL[o.status] || o.status, trackUrl: trackingUrl(o.carrier, o.tracking_no) });

export function orderHandlers({ json, body, requireAccount, throttle, token }) {
  const must = async (req, env, name, max) => { await throttle(req, env, name, max); const a = requireAccount(req); const t = token(req); if (!a?.real || !t) throw bad('Sign in with your verified email to use orders.', 401); return t; };
  const idOf = (req) => { const id = new URL(req.url).searchParams.get('id') || ''; if (!UUID.test(id)) throw bad('Bad id'); return id; };

  return {
    async orders(req, env) {
      const t = await must(req, env, 'orders', 60);
      if (req.method === 'GET') {
        const id = new URL(req.url).searchParams.get('id');
        if (id) {
          if (!UUID.test(id)) throw bad('Bad id');
          const [o] = await sb(env, t, 'GET', `orders?id=eq.${id}&select=*`);
          if (!o) throw bad('Order not found', 404);
          const ev = await sb(env, t, 'GET', `order_events?order_id=eq.${id}&select=status,note,created_at&order=created_at.asc`);
          return json({ order: withTrack(o), events: ev.map((e) => ({ ...e, label: ORDER_LABEL[e.status] || e.status })) });
        }
        const rows = await sb(env, t, 'GET', 'orders?select=*&order=created_at.desc&limit=200');
        return json({ orders: rows.map(withTrack) });
      }
      if (req.method !== 'POST') throw bad('Method not allowed', 405);
      const b = await body(req), o = cleanOrder(b);
      if (!o.status) o.status = 'planned';
      const [row] = await sb(env, t, 'POST', 'orders', o, 'return=representation');
      await sb(env, t, 'POST', 'order_events', { order_id: row.id, status: row.status, note: 'Added to your orders' });
      return json({ order: withTrack(row) });
    },

    async order(req, env) { // update one order: status, tracking, notes; every status change is a timeline event
      const t = await must(req, env, 'order', 60); const id = idOf(req);
      if (req.method === 'DELETE') { await sb(env, t, 'DELETE', `orders?id=eq.${id}`); return json({ ok: true }); }
      if (req.method !== 'POST' && req.method !== 'PATCH') throw bad('Method not allowed', 405);
      const b = await body(req), o = cleanOrder(b, { partial: true }), note = str(b.note, 300, 'Note');
      const [before] = await sb(env, t, 'GET', `orders?id=eq.${id}&select=status`);
      if (!before) throw bad('Order not found', 404);
      let row = before;
      if (Object.keys(o).length) { [row] = await sb(env, t, 'PATCH', `orders?id=eq.${id}`, o, 'return=representation'); if (!row) throw bad('Order not found', 404); }
      if ((o.status && o.status !== before.status) || note) await sb(env, t, 'POST', 'order_events', { order_id: id, status: o.status || before.status, note });
      return json({ order: withTrack(row) });
    },

    async addresses(req, env) {
      const t = await must(req, env, 'addresses', 40);
      if (req.method === 'GET') return json({ addresses: await sb(env, t, 'GET', 'addresses?select=*&order=created_at.asc&limit=10') });
      if (req.method === 'DELETE') { await sb(env, t, 'DELETE', `addresses?id=eq.${idOf(req)}`); return json({ ok: true }); }
      if (req.method !== 'POST') throw bad('Method not allowed', 405);
      const have = await sb(env, t, 'GET', 'addresses?select=id&limit=10');
      if (have.length >= 5) throw bad('You can save up to 5 addresses. Delete one first.');
      const [row] = await sb(env, t, 'POST', 'addresses', cleanAddress(await body(req)), 'return=representation');
      return json({ address: row });
    },
  };
}
