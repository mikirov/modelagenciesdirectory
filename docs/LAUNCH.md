# Launch checklist

## Before opening registration

**Legal**
- [ ] Counsel reviews the eight policies in `content/legal.ts` against `docs/gdpr/decision-log.md`.
- [ ] The internal GDPR pack in `docs/gdpr/` is complete and `docs/gdpr/review-checklist.md` is signed.
- [ ] DPIA screening and any required DPIA are approved (`docs/gdpr/dpia.md`).
- [ ] Retention periods in `docs/gdpr/retention-schedule.md` are confirmed and the code's retention jobs match them.
- [ ] Price display states that prices exclude VAT and shows any applicable VAT before confirmation; Stripe Tax is configured if a tax-inclusive total is promised.
- [ ] Public contact is `SUPPORT_EMAIL`.
- [x] **Online withdrawal function** (Article 11a of Directive 2011/83/EU, since 19 June 2026). `/withdraw` is linked as "Withdraw from contract here" in every footer, on both Membership pages and in the subscription terms. It works without signing in, its only button reads "Confirm withdrawal here", and the acknowledgment email repeats the statement with the date and time. Billing staff see open withdrawals under Administration, Billing, with the 14-day refund date, refund with the existing button and then mark them handled.
- [ ] A lawyer confirms the withdrawal wording, and whether your country prescribes its own button labels.
- [ ] Policies stay out of search engines until one is published in Admin > Policies as reviewed by a lawyer.
- [ ] The legal entity details in `lib/entity.ts` are correct.
- [ ] Decide on refunds and the right of withdrawal.
- [ ] Review the process for members under 18. Keep registration for them closed until then.

**Decisions under Admin > Settings**
- [ ] Prices for photographers and brands
- [ ] Days of grace after a failed payment
- [ ] Smallest group size for statistics
- [ ] Countries open at launch
- [ ] Who may read reviews about models

**Sales and НАП**
- [ ] The accountant confirms the VAT registration in `lib/entity.ts`. With a VAT number there, documents show 20% VAT; without one, none.
- [ ] The accountant confirms payment code 4 and Stripe's details in `lib/sales/seller.ts`.
- [ ] The shop is declared to НАП (Annex 33) before the first sale, and its number entered in Admin > Settings.
- [ ] One real payment and refund checked under Admin > Sale documents.

**Technical**
- [ ] Values set in Vercel for Production and Preview ([DEPLOY.md](DEPLOY.md))
- [ ] Backups on for the production database, and one restore tried. Railway allows backup schedules only on its Pro plan.
- [ ] `FILE_ENCRYPTION_KEY` stored in a password manager
- [ ] Stripe set up, with one real payment and refund tried
- [ ] Email domain verified with SPF, DKIM and DMARC, and one message received
- [ ] Two super administrators with two-factor sign-in
- [ ] An uptime monitor on `/api/health`
- [ ] Domain connected, `SITE_URL` set, site verified in Google Search Console and Bing Webmaster Tools (`GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION`), sitemap submitted
- [ ] Official Google and Apple button artwork added, if those are used
- [ ] Tested on a real iPhone and a real Android phone, and with a screen reader

## Acceptance criteria

From section 20 of the specification.

| | Criterion | State |
|---|---|---|
| 1 | Public, directory, trust and legal pages are responsive | Done. Tested at 360 px in both themes |
| 2 | Design system and both themes | Done |
| 3 | Distinct application and permissions per account type | Done |
| 4 | Manual approval before access | Done |
| 5 | Approval and paid subscription are separate | Done |
| 6 | Confirmed prices right, others not invented | Done |
| 7 | Freelance models are read-only | Done |
| 8 | Represented models review and report after approval | Done |
| 9 | Mother agencies review with verified relationships | Done |
| 10 | Local agencies review models with verified relationships | Done |
| 11 | Photographers and brands review models only | Done |
| 12 | Evidence private, publication moderated | Done |
| 13 | Model reviews cover conduct only | Done |
| 14 | Reply, dispute and appeal | Done |
| 15 | Payment cannot influence results | Done, with a test on the code itself |
| 16 | Guardian safeguards under 18 | Built, closed until legal review |
| 17 | Minors private by default | Built, closed until legal review |
| 18 | Reports separate gross, invoiced, received, outstanding, deductions, net | Done |
| 19 | Statistics hide small groups | Done. Closed until the group size is decided |
| 20 | Private files inaccessible to others | Done |
| 21 | Admin has MFA, separate roles, audit log | Done |
| 22 | Sensitive actions authorised and logged | Done |
| 23 | Webhooks control access | Done |
| 24 | Accessibility | Automated checks pass on public, member and admin pages. **A screen-reader test by a person is still needed** |
| 25 | No fabricated data or claims | Done. Examples are marked and kept out of search engines |
| 26 | Legal review | **Open** |
| 27 | Tests for permissions and main journeys | Done |
| 28 | Monitoring, backups, incident response, support | Support and procedures are written. **Backups and monitoring have to be turned on** |

## Where the site differs from the specification

- **Replies, disputes and claiming are free.** Section 4 lists them under the paid Verified Agency plan, but sections 2 and 15 rule out paying for fairness. Charging for the right to answer criticism would do that.
- **Local agencies pay only the €9.95 subscription**, as you decided. There is no base fee.

## Known issues

- Evidence is not deleted automatically. The setting only records the decision until the period is confirmed.
- Deleting an account does not delete the person at Stripe. Do that in the Stripe dashboard.
- A restriction request is handled by hand.
- When a guardian declines a change to a verified report, the report becomes a draft. The verified version stays in its history, but leaves the statistics until it is sent again.
- Statistics are calculated on every visit. That is fine for thousands of reports and will need a cache later.
- The interface is in English. The text is ready for translation in `messages/`.
- The mobile app does not exist yet. Its sign-in needs the Better Auth plugin for native apps.
