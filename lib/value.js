// One factory for the value features, so lib/router.js needs a single line (see docs/VALUE-PROP.md):
//   Object.assign(handlers, valueHandlers({ json, bad, body, throttle, acct, getStore, paid, getRates }));
import { shopHandlers } from './shopcheck.js';
import { decideHandlers } from './decide.js';
import { watchHandlers } from './watch.js';

export function valueHandlers(deps) {
  return { ...shopHandlers(deps), ...decideHandlers(deps), ...watchHandlers(deps) };
}
