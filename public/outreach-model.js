// Pure helpers for the owner's outreach workspace: no DOM, no network, so Node can test them.
// The "AI" here is a template engine plus keyword rules. Nothing is sent: the owner copies, opens a mailto link or
// downloads an .eml draft, then reads, edits and sends it from their own mailbox.
export const STAGES = ['drafted', 'sent', 'replied', 'negotiating', 'won', 'lost', 'do-not-contact'];
const EMAIL_RE = /^[^\s@<>"(),;:]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const oneLine = (v) => String(v ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ').trim();

export const norm = (s) => oneLine(s).toLowerCase().replace(/\s+/g, ' ');
const domainOf = (s) => { const v = norm(s); const m = v.match(/@([a-z0-9.-]+)$/) || v.match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/); return m ? m[1].replace(/^www\./, '') : null; };

// True when the brand, its email or its domain is on the owner's do-not-contact list.
export function blocked(dnc, { brand, email, sourceUrl } = {}) {
  const list = (Array.isArray(dnc) ? dnc : []).map(norm).filter(Boolean);
  const keys = [norm(brand), norm(email), domainOf(email), domainOf(sourceUrl)].filter(Boolean);
  return keys.some((k) => list.includes(k));
}

// One pass over the text: a value that itself contains {{x}} is inserted as plain text and never expanded again.
// Empty or unknown fields show as [name] and are listed in `missing`, so a gap is seen before sending.
export function merge(tpl, fields, allowed) {
  const missing = new Set();
  const out = String(tpl ?? '').replace(/\{\{\s*([A-Za-z]\w{0,30})\s*\}\}/g, (_, k) => {
    const v = (!allowed || allowed.includes(k)) && Object.hasOwn(fields || {}, k) ? oneLine(fields[k]) : '';
    if (!v) { missing.add(k); return `[${k}]`; }
    return v;
  });
  return { text: out, missing: [...missing] };
}

export function draft(kit, key, fields, dnc = []) {
  const t = kit?.templates?.[key];
  if (!t) return { ok: false, error: 'Unknown template' };
  if (key !== 'optout_ack' && blocked(dnc, fields)) return { ok: false, error: 'This brand is on your do-not-contact list. No draft made.' };
  const f = { contactName: 'team', ...fields };
  const subject = merge(t.subject, f, kit.fields), main = merge(t.body, f, kit.fields);
  const foot = t.footer ? merge(kit.footer, f, kit.fields) : { text: '', missing: [] };
  return { ok: true, subject: subject.text, body: main.text + (foot.text ? '\n\n' + foot.text : ''), missing: [...new Set([...subject.missing, ...main.missing, ...foot.missing])] };
}

// Keyword rules, checked in this order so "not interested, remove me" is an opt-out and "not interested" is never "interested".
const RULES = [
  ['unsubscribe', /\b(unsubscribe|opt[\s-]?out|remove (me|us)|take (me|us) off|stop (emailing|contacting|writing)|do not (contact|email)|don'?t (contact|email)|no more emails?)\b/i, 'optout_ack', 'do-not-contact'],
  ['not_interested', /\b(not interested|no thanks|no,? thank you|not (a )?(good )?fit|not at this time|not right now|we('ll| will) pass|no interest|we decline)\b/i, null, 'lost'],
  ['wants_ranking', /(\brank(ed|ing)?\s+(us\s+)?(higher|first|top|above)|\btop (spot|position|placement|of (the )?(list|results|page))|\bfirst (position|place|spot)|\b(appear|show (us|our \w+)?|list us) first|\bnumber one\b|#\s*1\b|\bpriority (placement|listing|ranking)|\bguaranteed? (placement|position|ranking))/i, 'polite_decline', 'negotiating'],
  ['wants_price', /\b(price|prices|pricing|rate card|rates|cost|costs|how much|fees?|budget|quote|media kit|charges?)\b/i, 'reply_price', 'negotiating'],
  ['interested', /\b(interested|sounds (good|great|interesting)|let'?s (talk|chat|connect)|happy to|keen|tell me more|more (info|information|details)|set up a call|schedule a call|book a call)\b/i, 'reply_interest', 'replied'],
];
export function classifyReply(text) {
  const t = String(text ?? '').slice(0, 20000);
  for (const [kind, re, next, stage] of RULES) if (re.test(t)) return { kind, next, stage };
  return { kind: 'unclear', next: null, stage: 'replied' };
}

// CSV for the pipeline. Every cell quoted; a leading = + - @ or tab is defused so a spreadsheet never runs it as a formula.
export function toCsv(rows) {
  const cols = ['brand', 'email', 'sourceUrl', 'category', 'stage', 'updatedAt', 'notes'];
  const cell = (v) => { let s = String(v ?? '').replace(/\r?\n/g, ' '); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  return [cols.join(','), ...(rows || []).map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}

// A mailto link the owner clicks to open their own mail app. The address must be a plain email; no headers can be smuggled.
export function mailto(to, subject, body) {
  const addr = oneLine(to);
  return 'mailto:' + (EMAIL_RE.test(addr) ? addr : '') + '?subject=' + encodeURIComponent(oneLine(subject)) + '&body=' + encodeURIComponent(String(body ?? ''));
}

// An unsent .eml draft (X-Unsent: 1 makes Outlook and others open it as a draft to edit and send).
const b64 = (s) => btoa(Array.from(new TextEncoder().encode(s), (c) => String.fromCharCode(c)).join(''));
export function eml(to, subject, body) {
  const addr = oneLine(to);
  return ['To: ' + (EMAIL_RE.test(addr) ? addr : ''), 'Subject: =?UTF-8?B?' + b64(oneLine(subject)) + '?=', 'X-Unsent: 1', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(String(body ?? '').replace(/\r?\n/g, '\r\n'))].join('\r\n');
}
