// Delivery-services directory (public/ship-to-me.html). Read-only: Landed does not ship, hold, forward or insure anything.
// The data is checked at load; a bad entry is dropped rather than served.
import DATA from '../data/forwarders.json' with { type: 'json' };
import { validateService, validateData } from '../public/ship-model.js';

export const DATA_ERRORS = validateData(DATA);
export const SERVICES = DATA.services.filter((s) => s.verified === true && validateService(s).length === 0);
export const REJECTED = DATA.rejected || [];

export function forwarderHandlers({ json, bad, throttle }) {
  return {
    async forwarders(req, env) {
      if (req.method !== 'GET') throw bad('Method not allowed', 405);
      await throttle(req, env, 'forwarders', 300);
      return json({ updated: DATA.updated, about: DATA.about, services: SERVICES, rejected: REJECTED });
    },
  };
}
