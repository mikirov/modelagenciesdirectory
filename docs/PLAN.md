# MAD. implementation plan

Source brief: `docs/SPEC.md` (MAD. Website Generation & Implementation Specification). Section numbers below (§) refer to it.
Reference project: `modeling-portfolio` (velishe.vercel.app).
Status: **approved on 15 December 2026. Build in progress.**

---

## 1. What gets built

One Next.js repository, deployed on Vercel, with a Railway Postgres database and a private Railway storage bucket. It has three separate surfaces (§2, §22.4):

| Surface | Path | Who |
|---|---|---|
| Public website | `/` | Everyone. The only part search engines can index. |
| Member application | `/app` | Signed-in applicants and members |
| Administration | `/admin` | Staff roles only, two-factor sign-in required |

All three call the same server-side rules. A versioned JSON API at `/api/v1` uses those rules too, so a later React Native app can reuse it (§2, §11).

**What "done" means here.** At the end of this plan you have a working, tested application. It is not cleared for public launch. Counsel review (§14), a moderation team, confirmed policies (§23) and a live Stripe account are still needed, and code can't supply them.

---

## 2. Decisions

### Made on 15 December 2026

| # | Decision | Answer |
|---|---|---|
| D0 | How to proceed | Build all checkpoints. Stop before pushing or deploying. |
| D1 | Where the database lives | A new Railway project, separate from `velishe`. MAD. will hold identity documents, minors' data and reviews of agencies, possibly including VÈLISHE. Keeping it apart supports the independence rule (§1, principle 5). |
| D2 | Stripe products | Created by a script, `bun run stripe:setup`, run once with the sandbox key. |
| D3 | Local Agency fee (§23.3) | Local agencies pay only the €9.95 Verified Agency subscription. There is no €5.99 base fee. |

### Before launch (the build continues without them)

Each of these is a setting in `/admin/settings`. While it is empty, the feature it controls shows a clear blocked state. No value is invented (§23).

- Photographer and Brand/Client price and entitlements
- Whether agencies may submit financial reports
- Public visibility of model profiles and model reviews (default: members only)
- Evidence criteria and retention periods by jurisdiction
- Minimum group size for financial statistics (default: statistics off)
- Grace period, refunds, tax display, cancellation timing
- Launch countries and languages (default: English)
- Legal entity and final policy wording
- **Registration of minors.** The guardian flow is built and tested, but the switch stays off in production until counsel approves the process (§5, §22.7). This is not an 18+ rule. Under-18 applicants are told that guardian registration is not open yet.

---

## 3. What is reused from `modeling-portfolio`, and what changes

| Area | Reference project | MAD. |
|---|---|---|
| Framework | Next.js 16.0.7, App Router | Next.js 16.5.1. `npm audit` lists critical advisories for 16.0.7. |
| Runtime | Bun, `bun test` | Same |
| Database access | Drizzle + `postgres`, lazy `getDb()`, pool of 5 | Same pattern. A missing database is an error here, not an empty page. |
| Migrations | `drizzle-kit`, prints its target host | Same, and also run during the Vercel build |
| Styling | Tailwind 4 | Tailwind 4 with MAD. tokens |
| Email | Nodemailer over Zoho SMTP | Same, behind an interface |
| Rate limiting | In memory, per instance | Stored in Postgres, so the limit holds across instances |
| Images | Base64 in Postgres | Encrypted files in a private bucket. Evidence must not sit in table rows. |
| Admin | Separate repository | Same repository, separate permissioned area |
| Accounts, payments | None | New |

---

## 4. Main technical choices

**Authentication: Better Auth, stored in our own Postgres.** §2 allows Supabase Auth "or an equivalent established provider". Better Auth provides email verification, password reset, two-factor codes and session revocation. It keeps identity data in one EU database and avoids a second vendor.

**Files are encrypted by the application.** §2 and §14 require encrypted storage, and Railway lists server-side encryption as not yet supported for buckets. Each file is therefore encrypted with AES-256-GCM before upload, using its own key, which is wrapped by a master key held in Vercel. Consequences:
- Files pass through the server, so the limit is 4 MB each because Vercel caps request bodies. Several files per submission are allowed.
- Downloads use links that expire after 60 seconds, are tied to the signed-in user, and are logged each time.
- **Losing the master key loses the files.** It needs a backup outside Vercel.
- Railway buckets have no versioning or snapshots, so a scheduled backup is required before launch.

**Money** uses Postgres `numeric` and `decimal.js`, never floating point. Every amount keeps its ISO 4217 currency and is never converted silently.

**EU hosting.** Vercel functions in Frankfurt, Postgres and bucket in Amsterdam.

**Text** lives in message catalogues (`next-intl`), not in components. English first.

**Fonts** (Bodoni Moda, Inter) are self-hosted, so visitors' browsers make no requests to Google.

---

## 5. Brand

The brand sheet of December 2026 is the source. Colours are in `app/globals.css`, and `/design` shows every component.

### Logo
- The logo is redrawn from the sheet in `brand-kit`, which also holds the guidelines. `node brand-kit/source/site.mjs` writes the files in `public/brand` and the icons in `app`, so change the logo there and not in those files.
- There are three versions: the full lockup, the wide version for the header and footer, and "MAD." alone for small spaces. The browser tab shows the M and follows the device's theme.

### Components
- Primary buttons are Obsidian, and carry an arrow when they lead to another page. Secondary buttons have a Champagne outline.
- Ratings are Champagne stars on Stone. The number is always written beside them.
- Section titles are spaced Bodoni Moda capitals.

### Colour contrast
Two brand colours miss the WCAG 2.2 AA minimum of 4.5:1 for normal text on Ivory:

| Colour | On Ivory | Use |
|---|---|---|
| Obsidian `#0B0B0B` | 17.8:1 | All main text |
| Taupe `#8D8276` | 3.4:1 | Form borders and decoration only |
| Champagne `#B69A6A` | 2.4:1 | Rules, outlines, stars and ornament only |
| **Added:** Deep Grey `#6B6257` | 5.4:1 | Secondary text in the light theme |
| **Added:** Deep Gold `#7D6740` | 4.9:1 | Small accent text in the light theme |

On Obsidian, Taupe (5.2:1) and Champagne (7.3:1) both pass. The dark theme uses a slightly lighter grey, `#A0968A` (6.8:1), for small text so it stays comfortable to read.

---

## 6. Permissions

One file, `lib/permissions/matrix.ts`, holds the §4.8 matrix. Every API route, server action and page query goes through one check, in this order:

1. Signed in, with a valid session
2. Application approved
3. Subscription active, where the action needs one
4. Role allows the action
5. Role allows this **type** of target
6. A verified professional relationship exists with this target
7. Not a self-review, and not the member's own organisation
8. Guardian approval recorded, if the member is under 18

Hiding a button is never the control.

| Reviewer | Agency | Model |
|---|---|---|
| Freelance Model | No | No |
| Represented Model | Yes, verified relationship | No |
| Mother Agency | Local agencies only, verified relationship | Yes, verified relationship |
| Local Agency | No | Yes, verified relationship |
| Photographer | No | Yes, verified relationship |
| Brand/Client | No | Yes, verified relationship |

Database constraints repeat the review directions, so a bug in the application can't store a forbidden review. The audit log is append-only, enforced by a database trigger.

Staff roles are super admin, membership reviewer, verification reviewer, content moderator, dispute/appeal reviewer and billing administrator. Billing staff can't see moderation, and moderators can't see billing (§6.3). An appeal can't be assigned to the person who made the original decision.

---

## 7. Data model

All tables use foreign keys, constraints, indexes and UTC timestamps.

- **Accounts:** `users`, `sessions`, `accounts`, `verifications`, `two_factors`, `user_roles`, `staff_roles`
- **Applications:** `applications`, `application_events`, `application_messages`
- **Profiles:** `model_profiles`, `model_private`, `agency_profiles`, `agency_private`, `agency_representatives`, `agency_claims`, `photographer_profiles`, `brand_client_profiles`
- **Guardians:** `guardian_relationships`, `guardian_consents`, `guardian_approvals`
- **Verification:** `verification_records`, `professional_relationships`
- **Reviews:** `agency_reviews`, `model_reviews`, `review_scores`, `review_responses`, `review_evidence`, `review_disputes`, `review_appeals`, `moderation_events`
- **Finance:** `booking_records`, `financial_reports`, `financial_report_items`, `financial_transactions`, `financial_report_versions`, `financial_evidence`, `campaign_records`, `brand_associations`
- **Billing:** `memberships`, `subscription_records`, `stripe_events`
- **Files:** `files` (storage key, wrapped encryption key, checksum, owner), `file_access_log`
- **Platform:** `saved_agencies`, `notifications`, `support_cases`, `abuse_reports`, `admin_actions`, `audit_logs`, `policy_versions`, `consent_records`, `platform_settings`, `rate_limits`, `data_requests`

Private fields (date of birth, guardian details, contact details) are in separate `_private` tables. A public query can't return them by accident.

Approval, verification and subscription are three separate records (§10). None implies another.

### States

```
Application    draft > submitted > under review > approved | rejected
                                   under review <> information requested
Membership     not started > pending > active > past due > cancelled | expired | refunded
Review         draft > awaiting guardian* > submitted > in moderation > right of reply
               > published | rejected      published > disputed > upheld | amended | removed > appealed
Report         draft > awaiting guardian* > submitted > under review > verified | disputed | rejected
               verified > amended (new version; the old one is kept)
Claim          submitted > under review > approved | rejected | information requested
                                                                       * under-18 members only
```

---

## 8. Stripe

### Products

| Product | Price | Setting |
|---|---|---|
| Freelance Model membership | €12.00 incl. VAT / month | `STRIPE_PRICE_FREELANCE_MODEL` |
| Represented Model membership | €12.00 incl. VAT / month | `STRIPE_PRICE_REPRESENTED_MODEL` |
| Mother Agency membership | €12.00 incl. VAT / month | `STRIPE_PRICE_MOTHER_AGENCY` |
| Photographer membership | €14.40 incl. VAT / month | `STRIPE_PRICE_PHOTOGRAPHER` |
| Brand and Client membership | €14.40 incl. VAT / month | `STRIPE_PRICE_BRAND_CLIENT` |

The setup script gives each price a fixed lookup key, so the site finds them without any IDs. The settings above are optional overrides and accept a `price_…` or a `prod_…` ID. Before opening checkout, the site checks the amount, currency and interval against this table and refuses on a mismatch.

### Flow
1. Checkout opens only for an approved applicant, and the server chooses the price from the approved role.
2. Payment takes place on Stripe's hosted page. No card data reaches MAD.
3. Returning from Stripe shows "confirming payment". It grants nothing.
4. A signed webhook activates the membership. Each event is stored and processed once. The subscription is re-read from Stripe, so late or out-of-order events can't cause a wrong state.
5. Failed, cancelled, refunded and expired payments update access the same way.
6. Cancelling never touches reviews or reputation. The moderation and ranking code has no access to billing data, and a test enforces that.

### Keys
The keys in your photo are cut off on screen, so they can't be used, and I don't enter keys on your behalf. Copy them from Stripe into `.env.local` and into Vercel. Please don't paste the secret key into the chat.

---

## 9. Build checkpoints

Each checkpoint ends with passing tests and a commit on `main`. Nothing is pushed to GitHub without your approval.

| # | Checkpoint | Contents | Finished when |
|---|---|---|---|
| 0 | Plan | This document, the spec | Committed |
| 1 | Foundation and design system | Project setup, tokens, light and dark themes, logo, component library, `/design` reference page (development only) | Contrast and keyboard checks pass |
| 2 | Data and permissions | Full schema, migrations, permission check, audit log, settings | Every cell of the matrix is tested, against a real Postgres |
| 3 | Sign-in | Registration, email verification, reset, two-factor, sessions, rate limits, staff access | Staff without two-factor are refused |
| 4 | Applications and guardians | Six application forms, saved drafts, guardian invitation and consent, admin queue, requests for information | An under-18 application can't proceed without a guardian |
| 5 | Directory and profiles | Search, filters, agency profiles, claims, shortlist, comparison, model profiles | Private fields are absent from every public response |
| 6 | Membership and billing | Checkout, webhooks, billing portal, add-on, billing admin | Forged, repeated and out-of-order webhooks are handled |
| 7 | Files, relationships, reviews | Encrypted evidence, relationship checks, both review types, moderation, reply, disputes, appeals | Every forbidden review direction is blocked on the server |
| 8 | Financial reports | Itemised reports, calculated summary, versions, verification queue, group statistics | Small groups are suppressed, and arithmetic is exact |
| 9 | Dashboards and account | Six role dashboards, notifications, privacy controls, data export and deletion requests, support, full admin settings and audit log | Notification subjects contain no sensitive detail |
| 10 | Public pages and legal | Home, How It Works, Membership, Trust & Safety, About, editable legal pages, cookie consent, sitemap | Legal pages are marked as drafts |
| 11 | Hardening | Browser tests of all eleven §8 journeys, accessibility scan, access-control attacks, security headers, documentation | Results are recorded against the 28 criteria in §20 |
| 12 | Deployment | Railway and Vercel set up, migrations run, test payment | You approve the push, and a sandbox payment activates a membership |

The order follows §22. The design system comes before pages, guardians before minors, and moderation before public reviews.

---

## 10. Testing

- **Unit** (`bun test`): permission matrix, review directions, money arithmetic, currency rules, reputation averages, group suppression, guardian rules
- **Integration**, against real Postgres: applications, billing webhooks, moderation, disputes, report amendments, file access
- **Browser** (Playwright): the §8 journeys at desktop, tablet and phone sizes, in both themes, with an automated accessibility scan
- **Security:** reading another member's records by changing an ID, role escalation, upload abuse, rate-limit bypass, forged webhooks, evidence leaking through logs or API responses

Development data is synthetic. Every invented agency is named "Sample Agency …" and shown with a "Synthetic data" label, and the seed script refuses to run against production (§16).

---

## 11. Deployment

| Item | Setup |
|---|---|
| Railway | Project with `production` and `development` environments, each with its own Postgres and private bucket in Amsterdam |
| Vercel | Project linked to `mikirov/modelagenciesdirectory`, functions in Frankfurt. Preview deployments use the development database, never production. |
| Migrations | Run in the Vercel build before `next build`. A failed migration stops the release. |
| Domain | `modelagenciesdirectory.com`, connected last |

### Things only you can do
1. Put the Stripe keys, webhook secret and SMTP password into `.env.local` and Vercel.
2. Copy the Railway `DATABASE_URL` and bucket credentials into Vercel.
3. Approve pushing to GitHub.
4. Move the Vercel team to **Pro** if it is still on Hobby. Hobby is limited to personal or non-commercial use, and this site sells subscriptions.
5. Choose the first administrator's email address.

### Known risk
A note in `modeling-portfolio/scripts/verify-db.ts` says Railway's database address resolves to `netprotect.bg` on your network, which means a DNS filter is intercepting it. Local development therefore uses a Postgres container by default. Vercel is not affected.

---

## 12. Legal and operational gates before launch

From §14, all needing qualified counsel: GDPR and national privacy law, children's data and guardian consent, DSA duties, defamation and right of reply, subscription and refund terms, cross-border transfers, agency regulation, image rights, and every policy text.

Operational: moderation and support staffing, an incident plan, a tested backup restore, and an independent security test. Evidence files and minors' data make that test worthwhile.

Building privacy features does not by itself make MAD. compliant (§22.17).
