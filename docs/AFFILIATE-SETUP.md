# Affiliate links: how Landed earns, and what you must do

Landed puts your affiliate ID on the outbound links it shows, so a purchase made through the site can earn you a commission, including purchases that start from a free search. **No ID means a plain link and no commission.** Nothing here can invent an ID, and a programme only pays once you have joined it and been approved.

## What is automatic
- Every seller link in a result, every "where to look" link and the "Support link" tool pass through `lib/affiliate.js`.
- Each link gets `rel="sponsored noopener nofollow"` and a disclosure line, and the site has a disclosure section. Affiliate status never changes the ranking, and a test enforces that.
- The first rule that matches wins: Amazon (per country tag), Flipkart, a per-shop template, then the default template for every other shop.

## What you set (Vercel environment variables, all optional)
| Setting | What it is |
|---|---|
| `AMAZON_TAG_IN`, `AMAZON_TAG_US`, `AMAZON_TAG_GB`, `AMAZON_TAG_DE`, `AMAZON_TAG_AE` | Your Amazon Associates tracking ID for each country you are approved in. Each country is a separate account. |
| `FLIPKART_AFFID` | Your Flipkart Affiliate ID. Check the parameter name in your dashboard. |
| `AFFILIATE_TEMPLATES` | JSON of `{"shop.com": "https://network/redirect?id=YOURID&u={encoded}"}` for a shop that has its own programme (for example eBay Partner Network). |
| `AFFILIATE_DEFAULT_TEMPLATE` | One catch-all for every other shop, from a link-monetisation network you join, such as an Indian network (Cuelinks, vCommission and similar) or a global one (Skimlinks, Awin, Impact, Rakuten). Use `{encoded}` where the shop link goes. Take the exact format from your network's dashboard. |
| `AMAZON_TAG_ON_LIVE=1` | Off by default. See below. |

IDs are public identifiers (they appear in the link), so they are not secrets, but keep them in settings, not in the code.

## Amazon: read this before switching anything on
Amazon's Associates rules restrict showing prices that did not come from its own Product Advertising API next to tagged links. Landed's prices come from a search API, so **Amazon links are left untagged by default**. You can set `AMAZON_TAG_ON_LIVE=1` to tag them anyway. That is your informed decision and your account's risk: read the current Operating Agreement first. Amazon links in the "where to look" list show no prices of ours, so they are tagged whenever you have a tag.

## Rules you agree to follow
Disclose (the site already does). Do not click your own links, do not offer rewards for clicking, do not hide or shorten the link so the tag is concealed, and follow each programme's current terms. Commissions are paid only on tracked, completed, non-returned purchases by the programme, at its own rates.
