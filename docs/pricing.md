# Pricing model

The commercial model behind Alpha0, what changed from the first draft, and the maths
behind the numbers. **The executable version is `pricing/catalog.json`.** If this
document and the catalog disagree, the catalog wins and this file is the bug.

Last updated: 28 December 2026 · `catalogVersion: 1`

## The model at a glance

All prices USD. One license unlocks **macOS, iOS, Android, Windows and Linux**.

| | Personal | Studio | Studio Team |
| --- | --- | --- | --- |
| Audience | Solo artists, hobbyists, independent creators | Freelancers, small studios, plugin authors | Teams of 3+ |
| **Own it (one-off)** | **$69** | **$179** | — |
| **Annual** | **$35 / year** (≈$2.92/mo) | **$109 / year** (≈$9.08/mo) | **$9 / seat / month** ($324/yr for 3) |
| **Monthly** | **$4.50 / month** | **$12.90 / month** | **$11 / seat / month** |
| Devices | 2 | 4 | 4 per seat, pooled |
| Local profiles | 1 | 8 | 24 |
| Commercial work | ✓ | ✓ | ✓ |
| Developer authoring | — | ✓ | ✓ |
| Hosted review | — | subscription only | subscription only |
| Priority support | — | ✓ | ✓ |
| Team admin / pooled seats | — | — | ✓ |

**Policy:** 3-month Personal and Studio trial without a card · 30-day renewal grace ·
14-day offline grace · 7-day access tokens (400 days for perpetual) · 14-day refunds ·
12 months of updates with a perpetual license · 40% off future major versions for
owners · **students: 24 months of Studio free, issued as two 12-month terms** · 50% off
Studio and Team for verified teachers and registered non-profits · minimum 3 Team seats.

## What changed from the first draft, and why

The original sketch was:

- One-off: **$12** Personal / **$88** Studio — "own it plus minor upgrades"
- Subscription, billed annually: **$2.50** Personal / **$9.80** Studio — all updates
- One license for all five platforms

The direction was right — a hybrid of ownership and subscription is exactly what a
local-first creative tool should offer. Five things needed correcting.

### 1. The one-off prices were too low to maintain five platforms

$12 once cannot fund years of compatibility work across macOS, Windows, Linux, iOS and
Android. The fixed costs alone are material: Apple Developer membership, Windows code
signing, notarisation, WebView/WebKit differences, five sets of installers, and a
support inbox. A single 30-minute support reply at a $40/hour cost is $20 — more than
the entire Personal one-off. Low prices also signal "toy" to the exact buyers who need
a dependable tool.

The final one-off prices are **$69** and **$179**: still firmly in "indie tool" range,
but they can fund a year of updates and a support response.

### 2. "Minor upgrades" needed a definition

"Own it plus minor upgrades" creates an argument on day one: is 1.1 minor? Is 2.0 a
major? The model now says:

- The purchased version **keeps working forever**.
- **12 months of all updates** are included, major or minor.
- After that, owners keep the app and can **upgrade any future major version for 40% off**.
- Hosted services are not part of ownership, because they cost money every month.

That is easy to explain, easy to enforce in the license token (`updatesUntil`), and easy
to honour.

### 3. The subscription prices were close, but needed a monthly option

$2.50/month billed annually is $30/year; $9.80/month is $117.60/year. After payment
fees, a $30/year plan nets roughly $28 — before any support, hosting or update work.
The final annual plans land close to that instinct while staying viable:

- Personal **$35/year** ≈ $2.92/month
- Studio **$109/year** ≈ $9.08/month

A monthly option (**$4.50** / **$12.90**) covers the extra billing risk and payment
fees, and gives people a low-commitment way in. Paying annually saves 35% and 30%
respectively — a real discount, not a fake anchor.

### 4. Devices are the fair-use lever, not platforms

Charging per platform punishes the exact behavior the product is built for: sketching
on an iPad, finishing on a desktop. Instead:

- Personal: 2 activated devices.
- Studio: 4.
- Team: 4 per seat, pooled (`seats × 4`).

Every plan gets all five platforms. A device is a *concurrent activation*; users free a
slot from inside the app when they change machines.

### 5. Studios need seats, and hosted collaboration has to be subscription-only

A Studio license is for one person. Without a team tier, three animators share one key
and the license service becomes a support problem. **Studio Team** starts at 3 seats,
bills per seat, and pools device slots. Central billing, seat management and a shared
plugin library are the value, not a different app.

Hosted review (links, comments, version history) runs on our servers. It is marked
"rolling out" on the site and is included with Studio/Team **subscriptions**, never the
one-off license. Local profiles, templates and hand-off remain part of Studio ownership.

## The maths

### Subscription vs ownership

| | Personal | Studio |
| --- | --- | --- |
| One-off | $69 | $179 |
| Annual | $35 | $109 |
| Years of annual fees to equal the one-off | 1.97 | 1.64 |
| Major upgrade at 40% off | $27.60 | $71.60 |

Ownership is deliberately attractive: it is roughly two years of subscription for
Personal and one and a half for Studio. In exchange the buyer pays upfront, stops
receiving updates after 12 months, and needs no ongoing billing relationship. That is a
good trade for both sides — cash now, lower lifetime support obligation, no churn.

Subscriptions remain the better deal for anyone who wants continuous OS compatibility,
hosted review and priority support. The model does **not** pretend one is always
cheaper; the site says both plainly.

### Payment fees

Assuming a merchant of record at roughly 3% + $0.30 per charge:

| Charge | Fee | Effective rate |
| --- | --- | --- |
| $4.50 monthly | ≈$0.44 | 9.7% |
| $12.90 monthly | ≈$0.69 | 5.3% |
| $35 annual | ≈$1.35 | 3.9% |
| $109 annual | ≈$3.57 | 3.3% |
| $69 one-off | ≈$2.37 | 3.4% |
| $179 one-off | ≈$5.67 | 3.2% |

This is why monthly billing is not simply "annual ÷ 12", and why annual plans are worth
promoting.

### Illustrative first-year gross

A deliberately mixed 1,000-buyer example to sanity-check the model — **not a
forecast**:

| Segment | Assumption | Gross |
| --- | --- | --- |
| Personal | 300 perpetual, 200 annual, 100 monthly | $33,100 |
| Studio | 100 perpetual, 150 annual, 50 monthly | $41,990 |
| Team | 80 annual seats, 20 monthly seats | $11,280 |
| **Total** | | **≈$86,370** |

After ~4% payment fees and a 3% refund/chargeback allowance, that is roughly $80k
before tax, support, infrastructure and development. A more conservative 250-buyer mix
lands around $20k — which is exactly the scale where $12 one-off licenses would have
produced about $1.5k and no way to fund the next release.

## Why buyers accept it

- **One key, five platforms.** No "Pro for iPad" upsell, no per-seat surprise for a
  solo creator, no platform tax.
- **Ownership is real.** The app does not phone home to render, and a lapsed license
  never hides project files. Only new exports and Studio authoring pause.
- **Transparent renewal.** 12 months of updates is stated on the card, in the app and
  in the license agreement.
- **The trial is useful.** Three months of Personal and Studio tools, no card, no
  account. It is long enough to finish real work and decide.
- **Refunds are boring.** 14 days, no interrogation. This reduces support load more
  than it costs in refunds.

## The student program

Students skip the 3-month trial: the student program replaces it with a free Studio
license. Students are the one group where a free license is worth more than a discount.
A student who graduates into a studio should already know Alpha0, and a 50%-off coupon
does not clear the "should I even install this?" hurdle. The program is deliberately
generous but bounded:

| | Student term |
| --- | --- |
| Total allowance | **24 months free**, per person |
| Issued as | Two **12-month** Studio terms; the second is issued only after re-verification |
| Plan | Studio annual, 1 seat, 2 activated devices, 2 local profiles |
| Entitlements | Everything in Studio except hosted review and priority support |
| Renewal | Not automatic. The student re-applies with current proof of enrolment |
| After the program | 50% off Studio for 12 months, then list price |

**Why two years, in two terms?** A typical degree is three or four years; two years
covers the part where money is tightest without becoming a permanent free tier. Issuing
one 24-month term would make "still enrolled?" invisible for two years; two 12-month
terms cost the student one email a year and keep the allowance honest.

**Proof and enforcement.** A current student ID, an enrolment letter, or a current
timetable, sent from a school address, is enough. The license server caps the free
months per email across all keys, so re-issuing a key does not reset the allowance.
The cap is an accounting guard, not identity verification — an admin still has to look
at the proof before issuing the first term.

**Why not Personal?** Studio is where plugins, developer authoring and the full set of
profiles live; that is the product a student should learn. The two exclusions are the
features with ongoing server cost (hosted review) and a human on call (priority
support), so the free term does not create an open-ended support obligation.

**Teachers and non-profits** keep the existing 50% discount on Studio and Team. They
usually have an institutional budget and a procurement process; a one-off concession is
simpler than annual re-verification.

## What is deliberately *not* in the model

- **No watermark on low tiers.** It punishes the work, not the buyer, and makes the
  trial useless for judging output.
- **No per-export credits or tokens.** Creators cannot plan around them.
- **No "lifetime" team license.** Team collaboration depends on hosted services.
- **No fake urgency.** No countdowns, no "was $299" anchors that were never charged.
- **No mandatory account.** Only buying, activating and hosted features require one.

## Open questions for the owner

These are decisions, not bugs. The catalog can encode any of them later.

1. **Student verification.** The program assumes someone reviews proof of enrolment
   and re-checks it each year. Decide whether that is an inbox, a form with an upload,
   or a manual check during the existing support rota. Also decide whether a
   `.edu`-style address is required or any school address is accepted.
2. **Launch offer.** If you want one, make it explicit: "Founding price, first 500
   licenses, 20% off, ends 31 March". Do not fake a permanent discount.
3. **Purchasing-power parity.** A $35 annual plan is a week's income in some markets
   and an hour's in others. Regional pricing needs merchant-of-record support; decide
   before the first campaign.
4. **Team perpetual.** Not recommended: pooled devices and shared libraries need a
   server relationship. Keep Team subscription-only.
5. **Device counts.** 4 devices on Studio is generous. It is also the easiest lever to
   pull if support costs rise; change it in the catalog and the app follows.
6. **Upgrade credit.** The site promises that upgrading Personal → Studio credits what
   you already paid. Implement this in the merchant flow before selling both tiers.

## How to change a price safely

1. Edit `pricing/catalog.json` (the only place amounts are authored). Per-seat annual
   prices are **per month**; the server multiplies by 12.
2. Copy it to `site/catalog.json`.
3. Update `app/src/licensing/plans.ts` (the app mirrors the catalog for offline use).
4. Run:

```bash
cd licensing/server && npm test
cd ../../app && pnpm test -- tests/unit/licensing.test.ts && pnpm typecheck
cd ../site && npm test
```

The three suites fail loudly on drift: catalog parity, price maths, per-seat
annual × 12, savings percentages, markup hooks and the DOM price renderer. Then update
any prose that quotes a price (this file, `site/pricing.html` static values,
`site/pricing.js` fallback) — the tests check those too.

Existing licenses are unaffected by a future price change: their terms live in the
signed token and the stored record, not in the current catalog.
