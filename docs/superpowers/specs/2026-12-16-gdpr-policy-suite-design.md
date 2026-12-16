# GDPR policy suite — design

Date: 2026-12-16
Status: approved approach, builder review complete, pending user approval
Workstream: legal and privacy documentation (separate from staging seed, role lifecycle and social sign-in)

## Intent

MAD. currently ships eight public policy drafts in `content/legal.ts`. They describe the software accurately in outline, but they contain many `[… to be confirmed]` placeholders and the privacy notice is not yet a complete GDPR Article 13/14 notice. The operator also has no internal GDPR pack: no record of processing, no retention schedule, no breach runbook, no processor/transfer register and no documented rights procedure.

The goal is a counsel-ready documentation suite: comprehensive public policies plus an internal compliance pack, both grounded in what the repository actually does. A qualified Bulgarian/EU lawyer must still review and sign off the final text. This project produces drafts and evidence, not legal certification. "Complete" in this design means complete as a counsel-ready draft; publication is a separate gate.

## Why now

- The site handles identity documents, dates of birth, guardian data, payment data and review content that can affect people's work.
- Policies are noindexed until an administrator publishes a version marked `legallyReviewed`. The public pages therefore show a draft notice today.
- `docs/LAUNCH.md` lists "a lawyer reviews all eight policies" and "decide how long evidence and accounts of former members are kept" as open launch gates.
- Several policies make promises the code already implements (encryption, audit log, erasure, export, cookies). Others make promises that depend on facts not yet decided (retention, transfers, breach contact). The suite must separate these cleanly.

## Goals

1. Rewrite all eight public policies in `content/legal.ts` so each is complete, internally consistent and describes actual behaviour.
2. Expand `privacy` into a full GDPR notice covering controller identity, purposes, lawful bases and Article 9 conditions, data categories, sources, recipients, transfers, retention, rights, automated decisions, children, security and complaints.
3. Add an internal GDPR pack under `docs/gdpr/` for staff, auditors and counsel, including a DSA applicability assessment.
4. Ensure every factual claim about the software is traceable to code, schema or an existing operational document.
5. Move every undecided fact out of public text and into an explicit counsel decision log, so the public pages contain no square-bracket placeholders. Where a fact is legally mandatory but unknown, the draft states the process in wording that is true today (for example, "we keep it only as long as needed for the purposes described and for any period the law requires") without inventing a figure. The exact figure lives in the decision log until counsel confirms it.
6. Update `docs/LAUNCH.md` so the legal checklist reflects the new suite and its sign-off workflow.
7. Keep the existing publishing workflow: drafts in code, lawyer-reviewed versions published in Admin > Policies, `legallyReviewed` controls indexing.

## Non-goals

- Changing product behaviour, database schema or admin features.
- Translating the policies. English is the only locale today.
- Signing processor agreements, appointing a DPO or filing notifications with the CPDP.
- Providing legal advice or certifying compliance.
- Writing a full ISO 27001 or SOC 2 control set. Security mapping is limited to what exists and what is missing.

## Anti-goals

- Copying a generic template that does not match the actual site.
- Inventing retention periods, transfer mechanisms, authority details or liability wording.
- Claiming "GDPR compliant", "certified" or "audited".
- Leaving contradictory promises across policies (for example, a retention period that differs between privacy and data-requests).
- Publishing public text while a material fact is still marked "to be confirmed".

## Constraints

- **Jurisdiction assumption:** controller is `Velishe Model Management EOOD`, established in Bulgaria. GDPR applies, together with the Bulgarian Personal Data Protection Act. The supervisory authority is the Commission for Personal Data Protection (CPDP). Consumer terms assume Bulgarian law and EU consumer protection.
- **Legal review:** final wording requires qualified counsel. The design identifies what counsel must decide rather than deciding it.
- **Source of truth:** the repository describes current behaviour. Where the code and the drafts disagree, the code wins unless the operator deliberately changes the product.
- **Policy model:** `content/legal.ts` holds drafts; `policy_versions` holds published, lawyer-reviewed text; `legallyReviewed` gates indexing; tests enforce structure and minimum length.
- **No personal data in internal docs:** the pack references roles and systems, not real people, real customer data or secrets.
- **Versioning:** earlier published versions remain in the database. Internal docs are versioned in git.
- **Publication gate:** no policy is published as `legallyReviewed`, and no public text asserts an unconfirmed lawful basis, retention period, transfer mechanism, liability term, VAT treatment or authority detail. Counsel answers the decision log first.
- **Product dependency:** role revocation at the end of a paid membership is agreed product behaviour but is not implemented in the repository today. Public wording may describe it only once the role-lifecycle change ships; otherwise the text must describe current behaviour.

## Approaches considered

1. **Layered documents in the repo (chosen).** Public drafts stay in `content/legal.ts`; the internal pack lives in `docs/gdpr/`. Each audience gets the right document; public text stays testable and publishable through the existing admin flow.
2. **One master GDPR document.** Everything in a single long text, with public pages derived from it. Rejected: the public notice and internal procedures have different audiences, language and update cadence. A single file becomes unreadable and hard to review.
3. **Database-managed policies.** Staff edit everything in Admin > Policies. Rejected for the internal pack: no diff, no review trail, and operational procedures do not belong in a public policy editor.

## Deliverables

### Public policies — `content/legal.ts`

All eight keep their existing slugs and structure (headings, lists, tables) so `policyBlocks`, `tidyPolicy` and the admin editor continue to work.

1. **terms** — identity and registration details; what MAD. is and is not; accounts; approval; agency listings; user content licence; prohibited conduct; moderation; reporting illegal content (DSA); search ordering; membership and payment; role loss and basic access; suspension and closure; liability; changes; governing law and consumer forum.
2. **privacy** — full GDPR Article 13/14 notice. Sections: controller and contact; whether a DPO/representative exists; data categories; purposes and lawful bases; Article 9 conditions where special-category data can appear; sources; recipients and processors; international transfers and safeguards; retention; security; automated decisions; rights; children; breach notification; complaints to the CPDP; changes. Includes a processing table aligned with the internal RoPA. It states plainly that some text is refused automatically before a person sees it (contact details, and comments on a model's appearance), while every moderation decision that affects publication is made by a person.
3. **cookies** — verify the four cookies (`mad.session_token`, `mad.two_factor`, `mad.state`, `mad-theme`), their lifetimes and the absence of local/session storage; ePrivacy rationale for no banner; third-party redirects; controls.
4. **subscriptions** — approval before payment; when the contract starts; price display stating that prices are in euros and exclude VAT, with any applicable VAT shown before confirmation; renewal; online cancellation; 14-day withdrawal (including the Article 11a online function); refunds; failed payments; price changes; members under 18; ending of the paid role and return to basic access; complaints and consumer forum.
5. **reviews** — who may review whom; relationship verification; permitted content; prohibited content (including special-category-adjacent material); automatic refusal before human moderation; moderation; right of reply; scoring; disputes; appeals; amendment and withdrawal; misuse; payment independence.
6. **conduct** — honesty; respect; confidentiality; non-retaliation; agency commitments; MAD. commitments; enforcement ladder; reporting.
7. **child-safety** — registration gate; guardian verification and consent; what guardians decide; what others never see; no contact through MAD.; no profiling; age-out; advice for guardians; reporting routes and emergency numbers.
8. **data-requests** — rights catalogue; in-account routes; requests without an account; guardian requests; identity verification; one-month timeline and extensions; free-of-charge rule; erasure blockers; records that survive erasure; directory removal; complaints.

Cross-policy consistency rules:

- One retention figure per data type across privacy and data-requests.
- One description of role loss and "basic access" across terms, subscriptions and privacy.
- One description of moderation and appeals across terms, reviews and conduct.
- One contact address everywhere: `{contact}`, resolved from `SUPPORT_EMAIL` with the entity email as fallback.
- No public square-bracket placeholders. If a fact is undecided, use wording that is true today or omit the promise and record the gap in the decision log.

### Internal pack — `docs/gdpr/`

1. **`README.md`** — purpose, audience, ownership, review cadence, how the pack relates to public policies, and the rule that it contains no personal data.
2. **`compliance-policy.md`** — governance: controller/processor roles, privacy-by-design, accountability, data protection principles, responsibilities (super administrator, membership reviewer, verification reviewer, content moderator, case reviewer, billing administrator), training expectations, annual review.
3. **`record-of-processing.md`** — RoPA table per activity: account and sign-in; applications and verification; guardian and minor data; professional relationships; reviews, replies, disputes and appeals; financial reports; directory listings and claims; saved/viewed agencies; memberships and payments; notifications and email; support and abuse reports; security logs, rate limits and audit; data subject requests; cookies and theme. Coverage is all processing, not only schema-persisted rows: the support inbox, Vercel and Railway operational logs, Stripe-held customer and invoice data, provider-side email logs and backups each get a row or an explicit processor reference. Each row records data categories, purpose, lawful basis or Article 9 condition, controller/processor role, recipients, transfers, retention and security measures. MAD. is the controller for platform data, including review and evidence content it decides to publish or moderate; agencies and brands are not processors for content they submit.
4. **`lawful-bases.md`** — proposed Article 6 bases and Article 9 conditions for counsel, with legitimate-interests assessments for security, trust and verification, public directory listings, review publication, aggregate statistics and the directory's own listings. Covers special-category data that can appear in identity documents, evidence, abuse reports, disputes and free text. Consent records are mapped to `consent_records` and guardian consents. Every proposal is marked for counsel confirmation before public text asserts it.
5. **`retention-schedule.md`** — proposed periods for sessions, verification links, guardian invitations, rate limits, applications and documents, relationship evidence, review evidence, dispute and appeal records, financial records and invoices, audit logs, file access logs, notifications, support cases, data requests and backups. Every unconfirmed period is marked as a counsel decision.
6. **`processors-and-transfers.md`** — processor register: Vercel (hosting and edge delivery), Railway (Postgres and S3-compatible bucket, Amsterdam), Stripe (payments), Zoho (SMTP, per `docs/PLAN.md`), Google and Apple (optional sign-in). Records role, data shared, DPA status, sub-processors, transfer mechanism (adequacy or SCCs), TIA status and owner. Each row carries an evidence field: repository document, contract reference or operator confirmation. Planning documents are evidence for the intended setup, not proof of the live configuration; the operator confirms production before counsel sign-off.
7. **`data-subject-rights.md`** — procedure per right (access, rectification, erasure, restriction, objection, portability, withdrawal of consent), mapped to the actual operations in `lib/domain/privacy.ts`, `lib/domain/data-export.ts` and `lib/domain/erasure.ts`; identity checks; one-month deadline and extension; guardian handling; exemptions; response templates.
8. **`breach-response.md`** — detection, containment, risk assessment, 72-hour CPDP notification decision, individual notification, records, post-incident review, roles and contact tree. Aligned with `docs/SECURITY.md`.
9. **`dpia.md`** — screening questions and a DPIA for the review platform and any processing involving under-18s. Includes necessity/proportionality, risks to rights, safeguards (encryption, access control, moderation, guardian control, data minimisation) and residual-risk sign-off.
10. **`children.md`** — age gate, guardian verification, consent matrix, visibility defaults, no-contact rule, retention, age-out, reporting and the condition that registration remains closed until counsel and the guardian process are approved.
11. **`cookies.md`** — cookie and storage register with names, purposes, lifetimes, classification (strictly necessary/functional), and change-control rule.
12. **`security-measures.md`** — technical and organisational measures mapped to repository evidence: server-side authorisation, role matrix, MFA for staff, scrypt passwords, encrypted files, short-lived file links, audit log, rate limiting, CSP, cookie flags, secrets separation, backups and monitoring gaps.
13. **`dsa.md`** — DSA applicability assessment: whether MAD. is an intermediary service and online platform, which notice-and-action, statement-of-reasons, complaint-handling, out-of-court settlement and transparency duties apply, the micro/small-enterprise exemptions, and what the terms may therefore promise. Counsel decides applicability; the document records the assessment and the resulting terms wording.
14. **`decision-log.md`** — every open fact with owner, status and target date: DPO/privacy contact; whether an EU representative is needed; email provider and DPA; processor DPAs and SCCs; transfer impact assessments; Article 6 bases and Article 9 conditions; controller/processor role for user content; DSA applicability; VAT treatment and price display; retention periods; backup retention; liability wording; governing law and forum; CPDP notification obligations; children's registration decision; whether a DPIA is required and its approval.
15. **`review-checklist.md`** — counsel review checklist and publication checklist: policy slug, version, reviewer, date, changes, approval, database publication, indexing check, and confirmation that any product dependency (currently role revocation at membership end) has shipped or the wording describes current behaviour.

### Supporting documentation updates

- `docs/LAUNCH.md` — replace the generic "lawyer reviews all eight" item with the suite and decision-log workflow; add the internal pack and DPIA to the pre-launch gates.
- `docs/SECURITY.md` — cross-reference the breach runbook and the security-measures mapping; no behaviour change.
- `docs/DEPLOY.md` — no change unless the email provider or processor list changes.

## Facts already verified in the repository

These can be stated without asking counsel:

- Controller entity, UIC, registered address and contact: `lib/entity.ts`.
- Account data: name, email, password hash, time zone, verification state, two-factor state, sessions, IP address and user agent (`lib/db/schema/accounts.ts`, `lib/db/schema/platform.ts`).
- Application data: role, status, date of birth, answers, documents, verification records, decision history.
- Guardian data: relationship, contact, identity checks, consents and approvals.
- Relationship and review data: parties, dates, evidence, text, scores, moderation events, disputes, appeals, replies.
- Financial records: booking records, reports, items, transactions, evidence, versions.
- Membership and payment data: product, status, period end, Stripe customer and subscription IDs, webhook events, withdrawal requests. Card data never reaches MAD.
- Files: encrypted at rest with per-file keys; type inspected from content; links valid 60 seconds; access logged; no virus scanning.
- Cookies: four first-party cookies; no local or session storage; no advertising or cross-site tracking. Vercel Analytics and Speed Insights are installed in `app/layout.tsx` and measure aggregate page views and speed without cookies; the policies disclose this. The three auth cookies are HttpOnly, SameSite and `__Secure-`-prefixed on the live site; `mad-theme` is a plain `SameSite=Lax` functional cookie and is not HttpOnly or Secure.
- Security: server-side authorisation matrix, MFA for staff, scrypt passwords, rate limits, CSP, append-only audit log, secrets kept server-side.
- Rights tooling: in-account export, correction/deletion/restriction requests, guardian requests, erasure blockers, retention of reviews and financial records after erasure.
- Processors named in deployment and planning docs: Vercel, Railway, Stripe, Zoho, Google, Apple.
- No advertising, tracking pixels, cross-site profiling or sale of data. Vercel measures aggregate page views and page speed without cookies. No automated decision with legal or similarly significant effect. Some text is refused automatically before a moderator sees it: contact details, and comments on a model's appearance.
- Role revocation at membership end is agreed behaviour but not implemented in the repository, which currently only removes the role from `activeRoles` while leaving the `user_roles` row in place.

## Decisions for counsel or the operator

These must not be invented:

1. Whether a statutory DPO is required. The public privacy contact is `SUPPORT_EMAIL` regardless; if counsel requires a DPO, that role and escalation route are added.
2. Whether an EU representative is required (assumed not, because the controller is established in the EU).
3. The email provider and its DPA/transfer status; `docs/PLAN.md` says Zoho but the live configuration must be confirmed.
4. Signed DPAs and SCCs for Vercel, Railway, Stripe, Zoho, Google and Apple, plus transfer impact assessments.
5. The Article 6 lawful basis for each processing activity and the Article 9 condition for any special-category data, including evidence, identity documents, abuse reports, disputes and free text. The plan drafts proposals; counsel confirms them.
6. Whether MAD. is a controller or a processor for user-submitted review and evidence content. The working assumption is controller, because MAD. decides what is published and moderated.
7. Whether the DSA applies, and which duties follow.
8. VAT treatment and price display. The operator has decided that displayed prices exclude VAT and any VAT that applies is shown before confirmation. A tax-inclusive total requires Stripe Tax to be enabled; counsel should confirm that the final display meets EU pre-contract information rules for consumers.
9. Retention periods for identity documents, rejected/withdrawn applications, relationship and dispute evidence, audit logs, file access logs, backups and former-member records.
10. Accounting retention period under Bulgarian law and how it interacts with erasure.
11. Liability wording, governing law, place of jurisdiction and the consumer forum.
12. Whether the CPDP must be notified of anything before launch (for example, a data protection officer or processing register, if required).
13. Whether a DPIA is mandatory and who signs it off.
14. Whether and when registration for under-18s opens.
15. The legal name and address to show for the controller in each policy, and whether the founder relationship needs a specific disclosure beyond the existing notice.

## Publishing workflow

1. Drafts are updated in `content/legal.ts` and reviewed in git.
2. Counsel reviews the public text and records decisions in `docs/gdpr/decision-log.md`.
3. An administrator creates a new `policy_versions` row per slug in Admin > Policies, marks it reviewed and publishes it.
4. The public page shows the published text, removes the draft notice and allows indexing only when `legallyReviewed` is true.
5. Earlier versions stay in the database and remain available to the admin editor.
6. Internal documents are updated in the same change set as the public text they support.

## Verification

- `bun test tests/unit/policies.test.ts` — every policy has at least five sections, more than 400 words, no unresolved `{placeholder}`, no `**`, well-formed blocks and description lengths within range.
- Add a test that public policy text contains no square-bracket placeholder and no "to be confirmed".
- `bun run test:e2e -- tests/e2e/policies.spec.ts` — the cookie policy matches every cookie the site sets and the absence of local/session storage. Playwright, not Bun's test runner, runs this file.
- Manual consistency review: retention, role-loss, moderation and contact wording agree across all eight policies and the internal pack.
- Counsel checklist completed in `docs/gdpr/review-checklist.md` before any policy is published as reviewed.
- `bun run typecheck` and `bun run lint` — documentation-only changes must not break imports or tests.

## What is left to the builder

- Exact section order and prose within each policy, subject to the required sections and consistency rules.
- The precise RoPA rows, provided every processing activity in the agreed boundary is covered, including provider-held data such as the support inbox, platform logs, Stripe records, email logs and backups.
- The retention proposals, marked as proposals where counsel has not confirmed them.
- The breach runbook's operational detail, aligned with `docs/SECURITY.md`.
- The DPIA's risk scoring method, provided it is documented and defensible.
- Which existing docs receive cross-references, beyond the named updates.

## Out of scope for this design

The staging seed, role lifecycle after payment, daily revocation job and reminder email, Google/Apple configuration and any product behaviour change. Those are separate workstreams.
