// Known disposable or temporary email domains. Data only: no network fetch at runtime.
// A match on the domain or any parent domain counts (mx.mailinator.com matches mailinator.com).
// To extend: add lowercase domains below, keep the list sorted, update LAST_REVIEWED, and run npm test.
// Good sources to review against: the community "disposable-email-domains" list on GitHub and the domains your
// owner stats show as blocked attempts. Never add a mainstream provider (gmail.com, outlook.com, yahoo.com and so on).
export const LAST_REVIEWED = '2026-12-16';

export const DISPOSABLE_DOMAINS = new Set([
  '0-mail.com', '10minutemail.co.uk', '10minutemail.com', '10minutemail.net', '10minemail.com', '1secmail.com', '1secmail.net', '1secmail.org',
  '20minutemail.com', '33mail.com', 'anonaddy.me', 'anonbox.net', 'armyspy.com', 'binkmail.com', 'bobmail.info', 'burnermail.io',
  'byom.de', 'chacuo.net', 'cool.fr.nf', 'courriel.fr.nf', 'cuvox.de', 'dayrep.com', 'deadaddress.com', 'discard.email', 'discardmail.com',
  'discardmail.de', 'dispostable.com', 'dodgit.com', 'dropmail.me', 'einrot.com', 'email-fake.com', 'emailondeck.com', 'emailfake.com',
  'emailtemporanea.com', 'emailtemporanea.net', 'fakeinbox.com', 'fakemail.net', 'fakemailgenerator.com', 'fleckens.hu', 'getairmail.com',
  'getnada.com', 'gishpuppy.com', 'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.info', 'guerrillamail.net',
  'guerrillamail.org', 'guerrillamailblock.com', 'gustr.com', 'harakirimail.com', 'hide.biz.st', 'incognitomail.org', 'inboxbear.com',
  'inboxkitten.com', 'jetable.fr.nf', 'jetable.org', 'jourrapide.com', 'kasmail.com', 'linshiyouxiang.net', 'mail-temp.com', 'mail.tm',
  'mail7.io', 'mailcatch.com', 'maildrop.cc', 'mailexpire.com', 'mailforspam.com', 'mailinator.com', 'mailinator.net', 'mailinator2.com',
  'mailnesia.com', 'mailnull.com', 'mailpoof.com', 'mailsac.com', 'mailslurp.com', 'mailtemp.net', 'mintemail.com', 'moakt.com',
  'mohmal.com', 'mt2015.com', 'mvrht.com', 'mytemp.email', 'mytrashmail.com', 'nada.email', 'nomail.xl.cx', 'nospam.ze.tc', 'nwldx.com',
  'one-time.email', 'oneoffemail.com', 'owlymail.com', 'pokemail.net', 'rhyta.com', 'rootfest.net', 'sharklasers.com', 'shitmail.me',
  'sneakemail.com', 'spam4.me', 'spambog.com', 'spambox.us', 'spamgourmet.com', 'spamex.com', 'spamfree24.org', 'spaml.de', 'superrito.com',
  'teleworm.us', 'temp-mail.io', 'temp-mail.org', 'tempail.com', 'tempemail.net', 'tempinbox.com', 'tempmail.com', 'tempmail.dev',
  'tempmail.net', 'tempmail.plus', 'tempmailaddress.com', 'tempmailo.com', 'tempr.email', 'temporaryemail.net', 'temporary-mail.net',
  'tempsky.com', 'throwam.com', 'throwawaymail.com', 'tmail.ws', 'tmailor.com', 'tmpeml.com', 'tmpmail.net', 'tmpmail.org', 'trash-mail.com',
  'trashmail.com', 'trashmail.de', 'trashmail.io', 'trashmail.me', 'trashmail.net', 'trbvm.com', 'veryrealemail.com', 'vomoto.com',
  'wegwerfmail.de', 'wegwerfmail.net', 'wegwerfmail.org', 'yopmail.com', 'yopmail.fr', 'yopmail.net', 'zetmail.com',
]);
