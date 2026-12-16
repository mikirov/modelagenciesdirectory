# MAD. --- Website Generation & Implementation Specification

**Product:** MAD. --- Model Agencies Directory\
**Descriptor:** MODEL AGENCIES DIRECTORY\
**Founder attribution:** by VÈLISHE MODEL MANAGEMENT\
**Tagline:** Transparency. Reputation. Accountability.

**Purpose:** This document is the master build brief for an AI website
generator or development team. It defines the product, visual system,
pages, account permissions, user journeys, data model, security,
payments, testing, and launch requirements.

------------------------------------------------------------------------

## 1. Product vision

Build **MAD.**, an international, responsive website and professional
web application for the fashion-modeling industry. MAD. is an
independent professional reputation and industry-intelligence platform
for models, mother agencies, local agencies, photographers, and
brands/clients.

The platform helps: - Models research agencies before signing,
travelling, or accepting placements. - Mother agencies assess local
partner agencies and professional relationships. - Agencies,
photographers, and brands/clients assess a model's documented
professional conduct. - Members understand payment reliability,
commissions, deductions, booking opportunities, and professional
reputation. - The industry make better-informed decisions using
evidence-backed reviews and anonymised aggregate financial intelligence.

The central principle is **reputation works both ways**. Models can
review agencies; mother agencies can review local agencies; and verified
agencies, photographers, and brands/clients can review models'
professional conduct.

MAD. must not look or behave like a generic social network, talent
marketplace, gossip forum, or public rating site. It is a carefully
moderated professional directory and intelligence product.

### Non-negotiable principles

1.  Evidence before publication: reviews and sensitive claims require a
    verifiable professional relationship and appropriate supporting
    evidence.
2.  Payment never buys reputation: membership, paid badges, commercial
    relationships, or founder affiliation must not influence ratings,
    moderation, ranking, or review visibility.
3.  Privacy by default: personal data, identity documents, contracts,
    financial evidence, and minor-related information are private.
4.  Professional relevance: model reviews assess work conduct, never
    physical appearance or personal lifestyle.
5.  Independent governance: VÈLISHE Model Management is the founder, but
    MAD. applies the same rules to VÈLISHE and its partners as to
    everyone else.
6.  International readiness: design for multiple countries, currencies,
    time zones, languages, and local legal requirements.
7.  Accessibility and responsiveness: polished desktop and fully usable
    tablet/mobile-browser experiences.

## 2. Scope and technical architecture

Build a production-minded **responsive public website plus authenticated
web application**, with a separate permissioned administration area. The
public website explains the product and permits exploration of approved
public directory information. The secure application provides
role-specific dashboards and member functions.

A native iOS/Android app is outside this website build, but use reusable
components and API contracts that can support future React Native
clients.

### Suggested stack

-   Frontend: Next.js, React, TypeScript.
-   Styling: Tailwind CSS and reusable accessible components.
-   Backend: NestJS with TypeScript, or a structured Next.js server/API
    layer for an initial release. Keep business logic separate from UI.
-   Database: PostgreSQL.
-   Authentication: Supabase Auth or an equivalent established provider.
-   Files: private encrypted object storage; never expose evidence
    through public URLs.
-   Payments: Stripe for web subscriptions, behind a payment abstraction
    for future providers/app-store billing.
-   Email: transactional provider for verification, application status,
    receipts, and security alerts.
-   Analytics: privacy-conscious product analytics.
-   Monitoring: Sentry or equivalent.
-   Hosting: reputable cloud provider with EU-region hosting available.
-   Testing: unit, integration, end-to-end, accessibility, and security
    tests.

Use maintained, well-known libraries. Pin dependency versions. Include
`.env.example` with variable names and dummy placeholders only. Never
commit credentials, private keys, payment secrets, or real personal
data.

## 3. Brand system and visual direction

### Identity

-   Main wordmark: **MAD.**
-   Descriptor: **MODEL AGENCIES DIRECTORY**
-   Founder attribution: **by VÈLISHE MODEL MANAGEMENT**
-   Tagline: **Transparency. Reputation. Accountability.**

Always spell the founder brand **VÈLISHE** with a grave accent on È.
Never write VÉLISHE or Vélishe. MAD. is the primary brand; founder
attribution is secondary and must not dominate the interface.

### Visual language

Luxury editorial / high-fashion: refined, understated, premium,
authoritative, calm, and highly legible. Avoid startup clichés,
excessive gradients, playful illustrations, social-media styling, model
silhouettes, clothes-hanger symbols, and generic fashion icons.

### Colour tokens

  Token            Hex         Use
  ---------------- ----------- ----------------------------------
  Obsidian         `#0B0B0B`   Main text, dark surfaces
  Ivory            `#F6F3ED`   Default light background
  Champagne        `#B69A6A`   Restrained accent, rating stars
  Taupe            `#8D8276`   Form borders, decoration
  Stone            `#D9D3C9`   Borders, dividers
  White            `#FFFEFC`   Cards and high-contrast surfaces

Use Ivory as the default background. Support a complete dark theme
based on Obsidian. Maintain accessible contrast; do not use
Champagne for long body text where contrast is insufficient.

### Typography

-   Bodoni Moda or refined Didot-style serif for the wordmark and
    editorial display headings.
-   Inter or similarly legible sans serif for UI, forms, tables,
    financial data, and body text.
-   Restrained type scale, clear hierarchy, generous whitespace,
    consistent line lengths.
-   Tabular numerals for money, percentages, dates, and metrics.

### Design system

Create reusable tokens and components for buttons (primary, secondary,
tertiary, destructive, disabled, loading); inputs (text, email,
password, URL, phone, number, date, select, multiselect, textarea, file
upload); labels and validation; cards; profile headers; badges; chips;
tabs; accordions; modals; drawers; tooltips;
sortable/filterable/paginated tables; rating summaries; financial metric
cards; review cards; evidence and moderation status; application
timelines; notifications; skeletons; empty/error/success states; and
confirmation dialogs.

Build both light and dark themes. All components must support keyboard
navigation and visible focus states.

## 4. Account types, approval, and permissions

Registration does not automatically grant membership access. Every
professional membership application requires manual administrator review
and appropriate professional verification. **Approval and paid
subscription are separate steps.**

### 4.1 Freelance Model

An independent model not currently represented by a mother agency.

Application fields: - Professional name. - Date of birth (private; never
public). - Country and city of residence (publish only at a privacy-safe
level and with member control). - Professional portfolio URL
(required). - Instagram or other professional social profile
(optional). - Short professional experience summary. - Guardian
information and consent if under 18.

**Price: €5.99/month after manual approval.**

Permissions: - Browse/search the agency directory. - Read published
agency reviews. - View reputation category breakdowns and available
aggregate intelligence. - Compare agencies and save a private
shortlist. - Manage own profile and subscription. - **Cannot** publish
reviews, rate agencies/models, or submit financial reports.

This is a paid, read-only research membership. Do not accidentally grant
review or reporting permissions to this role.

### 4.2 Represented Model

A model represented by a mother agency.

**Price: €5.99/month after manual approval.**

Permissions: - Browse/search agencies and view published reputation
information. - Review agencies only where a genuine professional
relationship is verified. - Submit financial reports for their own
bookings and settlements. - Track gross bookings, invoiced, received,
outstanding, expenses, commissions, and net earnings. - Manage own
profile, portfolio, visibility, and report history.

Represented Models cannot submit model reviews.

### 4.3 Mother Agency

A professional agency representing models and placing them with local
partner agencies.

**Price: €5.99/month after manual approval and business verification.**

Permissions: - Research local agencies and models. - Review local
agencies where a genuine documented relationship is verified. - Review
models only where a genuine documented professional relationship is
verified. - Maintain a verified business profile. - View permitted
financial intelligence and own submitted reports. - Manage authorised
team members if enabled.

### 4.4 Local Agency

An agency may have an unclaimed directory profile. A representative may
claim and verify it.

**Verified Agency add-on: €9.95/month.** Base membership applicability
must remain configurable pending final confirmation.

Verified Agency features: - Business identity verification badge. -
Claim/manage the agency profile. - Update permitted business
information. - Respond to reviews under the platform policy. - Access
profile analytics and relevant insights. - Review models only where a
verifiable professional relationship exists. - Submit supporting
evidence privately.

Payment must not improve ratings, manipulate search ranking, remove
reviews, or change moderation outcomes. Do not imply payment is required
for a basic directory listing.

### 4.5 Photographer

Photographers may apply, but registration does not grant access. Every
membership requires manual administrator approval and appropriate
professional verification.

Photographers may submit reviews **only for models**, never for
agencies, photographers, or other account types. A model review must
relate to a verifiable professional working relationship, such as a
completed photoshoot, campaign, booking, or documented collaboration.

Photographer pricing and additional entitlements are not finalised. Make
them configurable and do not invent or display a price until confirmed.

### 4.6 Brand / Client

Brands and clients may apply, but registration does not grant access.
Every membership requires manual administrator approval and appropriate
professional verification.

Brands/clients may submit reviews **only for models**, never for
agencies or other account types. Reviews must relate to a verifiable
professional collaboration such as a campaign, booking, commercial
shoot, or documented project.

Pricing and additional entitlements are not finalised. Make them
configurable and do not invent or display a price until confirmed.

### 4.7 Administrator

Use a separate secure dashboard. Require MFA, role-based permissions,
least-privilege access, and audit logs. Support super admin, membership
reviewer, verification reviewer, content moderator, dispute/appeal
reviewer, and billing administrator. Grant multiple roles only
explicitly.

### 4.8 Minimum permission matrix

  -----------------------------------------------------------------------------------------------------
  Capability       Freelance    Represented  Mother agency   Local agency   Photographer   Brand/client
                       model          model                                              
  -------------- ----------- -------------- -------------- -------------- -------------- --------------
  Browse                 Yes            Yes            Yes            Yes   Configurable   Configurable
  directory                                                                              

  Read published         Yes            Yes            Yes            Yes   Configurable   Configurable
  agency reviews                                                                         

  Review agency           No  Yes, verified  Yes, verified             No             No             No
                               relationship   relationship                               

  Review model            No             No  Yes, verified  Yes, verified  Yes, verified  Yes, verified
                                              relationship   relationship   relationship   relationship

  Submit own              No            Yes        Only if        Only if             No             No
  financial                                     separately     separately                
  report                                        authorised     authorised                

  Claim/manage            No             No  If authorised    If verified             No             No
  agency profile                                                                         

  Administer              No             No             No             No             No             No
  platform                                                                               
  -----------------------------------------------------------------------------------------------------

Enforce permissions on the server/API, not merely by hiding UI controls.
Prevent self-reviews and reviews of one's own organisation. No role may
review an unauthorised target type.

## 5. Minors and guardian protection

Do **not** impose a blanket 18+ restriction. Eligible minors must be
able to use MAD. with enhanced safeguards.

Mandatory requirements: - A parent/legal guardian registers or
authorises the minor through the guardian's own email. - Guardian is the
primary account contact and controls consent, visibility, and sensitive
submissions. - Privately verify guardian identity and guardianship using
a legally reviewed process. - Keep date of birth private. - Never
publicly display home address, private contact details, school, precise
location, or travel plans. - No private agency messaging to underage
models. - Guardian approval required for reviews, financial submissions,
and other sensitive actions. - Guardian controls profile visibility and
can withdraw consent. - Maintain an auditable consent history. - Do not
use minors' data for advertising or unrelated profiling. - Apply
age-appropriate retention, access, and deletion rules.

The guardian must review content and evidence before submission. An
agency cannot bypass guardian controls. Obtain specialist legal review
for GDPR, national child-protection rules, cross-border consent, age
assurance, and retention before launch.

## 6. Core product modules

### 6.1 Global Agency Directory

Search by agency name and filter by country, city, agency type,
market/specialisation, on-stay versus direct booking (only if verified),
verification status, and available reputation information. Provide
transparent sorting, pagination, loading/empty/error states, and private
saved shortlists. Distinguish unclaimed from claimed/verified profiles.
Do not favour paid listings secretly.

### 6.2 Agency Profiles

Show approved agency name, logo, location, markets, business
description, type/specialisation, claim/verification status, approved
links, review summary, category breakdown, published reviews and
responses, permitted aggregated insights, report/appeal mechanism, and
last-updated date. Do not publish unverified claims, confidential
partner lists, private contact details, or internal references.

### 6.3 Reviews and Reputation

Permitted directions: 1. Model → Agency (Represented Model only;
Freelance Model is read-only). 2. Mother Agency → Local Agency. 3.
Agency → Model (eligible verified agency relationship). 4. Photographer
→ Model. 5. Brand/Client → Model.

No other review directions unless explicitly approved in a future
product decision.

**Agency review dimensions:** financial transparency, payment
reliability, booking opportunities, management, communication,
accommodation, contract transparency, overall professional experience.

**Model review dimensions:** professionalism, punctuality,
communication, reliability, work ethic, contractual compliance.

Never rate or review appearance, attractiveness, weight, body
measurements, body shape, ethnicity, personal lifestyle, private
relationships, or irrelevant personal attributes.

**Verification workflow:** 1. Confirm approved membership and reviewer
role. 2. Confirm target type is allowed for that role. 3. Establish a
genuine professional relationship. 4. Collect minimum necessary evidence
privately. 5. Run validation and abuse checks. 6. Route
flagged/sensitive submissions to human moderation. 7. Provide
appropriate right of reply. 8. Publish only after required moderation.
9. Preserve audit trail and allow appeal/dispute.

Evidence may include completed booking, contract, placement record,
campaign confirmation, invoice, or other appropriate proof. Do not
require excessive personal data; redact unrelated third-party
information.

**Safeguards:** - One review per defined relationship unless an approved
amendment policy applies. - Detect duplicates,
coordinated/retaliatory/fraudulent/incentivised reviews. - Prevent
self-reviews and conflicted reviews. - No paid review removal or rating
improvement. - Moderation independent from billing/commercial teams. -
Structured right of reply, dispute, and appeal. - Private evidence is
not public and is not automatically disclosed to the reviewed party. -
Prohibit doxxing, threats, harassment, discrimination, private personal
information, and unsupported allegations. - Keep internal agency
references distinct from public reviews; sensitive references are not
automatically public. - Retain records under a legally reviewed policy.

### 6.4 Financial Transparency and Reporting

Secure reporting for permitted account types, initially Represented
Models and any business roles explicitly authorised later.

Each report must distinguish: - Gross booking value. - Amount
invoiced. - Amount received. - Outstanding amount. - Agency
commission. - Partner-agency commission. - Accommodation. - Composite
cards / portfolio expenses. - Website fees. - Pocket money / advances. -
Taxi / driver costs. - Other deductions. - Net earnings.

Never treat gross bookings, invoices, cash received, and net earnings as
interchangeable.

Report fields: booking/job reference; job category (fashion, commercial,
editorial, e-commerce, beauty, runway, lookbook, advertising, other);
country/city; booking period; currency; gross amount; invoice
status/date; received amount/date; outstanding balance/due date;
itemised deductions and responsible party; net amount; private
supporting documents; status (draft, submitted, under review, verified,
disputed, rejected, amended).

Use precise decimal arithmetic. Preserve original currency values and
ISO 4217 currency code. Members may amend through an auditable workflow;
never silently overwrite verified records.

**Aggregate intelligence:** anonymised comparisons by country/city,
agency/market segment, placement duration, approved non-sensitive
cohort, job category, commission rates, accommodation/expense ranges,
payment reliability, and reported earnings where statistically
meaningful. Apply minimum cohort sizes, suppress sparse groups, prevent
re-identification, and never expose individual transactions. Label
self-reported, verified, estimated, and aggregated data clearly.

### 6.5 Booking and Campaign Database

Support fashion, commercial, editorial, e-commerce, beauty, runway,
lookbook, and advertising records. Show brand/campaign associations only
when substantiated and permitted. Require evidence and, where needed,
permission. Never imply endorsement or fabricate client relationships.

### 6.6 Professional Model Profiles

Include professional name, approved profile image/portfolio,
privacy-safe location, experience, placements, verified work history
where permitted, eligible professional reviews/references, and
visibility controls. Keep DOB, guardian data, personal
email/phone/address, identity documents, contracts, and financial
evidence private.

### 6.7 Verification

Separate workflows for individual identity, guardian
identity/guardianship, agency/business identity, professional role
(photographer, brand/client, agency representative), and professional
relationship. Explain what a badge verifies. A badge must not imply MAD.
guarantees quality, solvency, safety, or conduct.

### 6.8 Notifications

In-app/email notices for application states, verification, review
status, agency response, disputes/appeals, report status, subscription
renewal/cancellation/failure, and security changes. Do not reveal
sensitive review or financial details in email subjects or lock-screen
notifications.

## 7. Website information architecture

### Public website

1.  **Home:** MAD. identity, descriptor, tagline, concise platform
    explanation, Explore Directory / Apply / Sign In calls to action,
    two-way reputation and financial transparency explanation, trust and
    minor-safety principles. No unsupported member counts or claims.
2.  **How It Works:** account types, approval, evidence-backed reviews,
    financial reporting, moderation; clarify approval and payment are
    separate.
3.  **Agency Directory:** search/filter and approved public information;
    login wall for restricted information.
4.  **Agency Profile:** approved business details, verification
    explanation, public review summary/content only.
5.  **Membership:** account types, confirmed prices,
    application/approval process, recurring billing terms.
6.  **Trust, Safety & Review Policy:** eligibility, evidence, prohibited
    content, right of reply, disputes, appeals, privacy, minor
    safeguards, independence from paid ranking.
7.  **About MAD.:** independent positioning, founder attribution,
    conflict-of-interest disclosure, equal enforcement.
8.  **Legal:** Terms, Privacy, Cookies/consent,
    Subscription/Cancellation, Review Policy, Professional Conduct
    Guidelines, Child/Guardian Safety, Data Subject Request process. Use
    editable CMS content and require legal review before launch.

### Authenticated member application

9.  Sign in, password reset, secure recovery.
10. Choose account type.
11. Application form.
12. Guardian consent and verification.
13. Application status / request-for-information.
14. Membership checkout and subscription management.
15. Role-specific home dashboard.
16. Discover / agency directory.
17. Agency profile detail.
18. Compare agencies / saved shortlist.
19. Model profile and portfolio management.
20. Reviews list and submission.
21. Professional relationship verification.
22. Financial reports list/detail.
23. Financial report submission/editing.
24. Industry intelligence / aggregated reports.
25. Notifications.
26. Account settings, privacy, security, visibility.
27. Disputes and appeals.
28. Help and support.

### Administration

29. Admin sign-in with MFA.
30. Application queue.
31. Applicant detail and verification checklist.
32. Identity/business/guardian verification queue.
33. Professional relationship evidence queue.
34. Review moderation queue.
35. Disputes and appeals queue.
36. Agency profile claims queue.
37. Subscription/billing overview.
38. Refund/cancellation support (billing role only).
39. User and organisation management.
40. Abuse reports and risk flags.
41. Audit log.
42. Configuration for prices, role permissions, review categories,
    countries/currencies, thresholds, notification templates, and policy
    text.

## 8. Required user journeys

Implement every journey with explicit states, validation, permissions,
errors, and responsive screens.

### A. Freelance Model

1.  Visitor applies and selects Freelance Model.
2.  Enters professional identity, required portfolio URL, private DOB,
    residence, and optional professional social link/experience.
3.  If under 18, guardian authorisation and private verification are
    mandatory.
4.  Submits and sees Pending Review; can respond to requests for
    information.
5.  Admin manually reviews and approves/rejects/requests information.
6.  If approved, user activates €5.99/month subscription.
7.  Active user searches agencies, reads permitted reviews/reputation,
    compares agencies, saves private shortlist.
8.  Review and financial-report controls are unavailable.
9.  User manages privacy and subscription.

### B. Represented Model

1.  Applies as Represented Model with portfolio, identity, and
    mother-agency relationship details.
2.  Completes guardian flow if under 18.
3.  Admin verifies and approves/rejects/requests information.
4.  Approved user activates €5.99/month.
5.  Dashboard shows discovery, profile, reviews, financial reports,
    notifications.
6.  To review an agency, user submits relationship record and permitted
    evidence.
7.  Review passes validation/moderation before publication.
8.  User submits booking/financial report with itemised values and
    evidence.
9.  User tracks report status and amends/disputes through controlled
    workflow.

### C. Mother Agency

1.  Applies with business and representative details.
2.  Supplies company/role verification.
3.  Admin manually approves and verifies business.
4.  User activates €5.99/month.
5.  Dashboard shows directory discovery, saved agencies, submitted
    reviews, and permitted intelligence.
6.  Researches local agency.
7.  If relationship is genuine and documented, submits local-agency
    review with evidence.
8.  May review a model only with a verified professional relationship.
9.  Tracks moderation, replies, disputes, and reports.

### D. Local Agency

1.  Representative finds an unclaimed or claimed agency listing.
2.  Selects Claim This Agency.
3.  Submits company identity, authority to represent, and verification
    documents.
4.  Admin verifies claim.
5.  Representative activates applicable membership and optionally
    €9.95/month Verified Agency add-on.
6.  Manages approved profile fields and responds to eligible reviews.
7.  May review models only with a verifiable relationship.
8.  May dispute a review through formal process.
9.  Cancelling paid add-on removes add-on entitlements, not legitimate
    directory records or reviews.

### E. Photographer

1.  Selects Photographer and submits identity, portfolio, and
    professional proof.
2.  Admin manually verifies and approves/rejects/requests information.
3.  Approved user receives only configured entitlements.
4.  Can review a model only after verifiable collaboration.
5.  System blocks agency reviews and reviews of photographers/other
    account types.
6.  Standard evidence, moderation, reply, dispute, and audit rules
    apply.

### F. Brand / Client

1.  Selects Brand / Client and submits company identity, authorised
    representative, and professional proof.
2.  Admin manually verifies and approves/rejects/requests information.
3.  Approved user receives configured entitlements.
4.  Can review models only after documented collaboration.
5.  System blocks agency reviews and reviews of other account types.
6.  Standard evidence, moderation, reply, dispute, and appeal rules
    apply.

### G. Underage Model / Guardian

1.  Minor/guardian begins an eligible model application.
2.  Private DOB identifies under-18 status.
3.  Application cannot activate without guardian authorisation.
4.  Guardian receives secure invitation and verifies identity/legal
    authority.
5.  Guardian reviews consent, visibility, and data-processing
    information.
6.  Guardian approves and becomes primary account contact.
7.  Admin privately reviews guardian evidence.
8.  Minor profile is created with strict privacy defaults.
9.  Sensitive actions require guardian approval.
10. No private agency messaging is available.
11. Guardian may withdraw consent and request restriction/deletion under
    applicable policy.

### H. Review dispute / appeal

1.  Member or organisation flags a review with reason and review ID.
2.  System records timestamp and case.
3.  Review remains visible or is temporarily restricted according to
    documented risk policy; do not remove criticism automatically
    because it is disputed.
4.  Authorised moderator assesses case.
5.  Parties submit evidence privately.
6.  Moderator records decision, rationale, and policy basis.
7.  Parties receive status notice.
8.  Appeal is assessed by a different authorised reviewer where
    practicable.
9.  Every action is audit logged.

### I. Financial report

1.  Eligible member opens Financial Reports and selects Add Report.
2.  Enters job, currency, gross, invoice status, received, outstanding,
    deductions, and net.
3.  Adds optional private evidence.
4.  Reviews calculated summary.
5.  Server validates arithmetic and consistency.
6.  Report is submitted and marked Under Review or Verified according to
    policy.
7.  Member tracks status and requests an amendment.
8.  Only privacy-safe aggregates feed industry intelligence.

### J. Subscription

1.  User is approved before checkout.
2.  Correct role price and billing period are shown.
3.  User reviews renewal, cancellation, tax, and refund terms.
4.  Trusted payment provider processes checkout.
5.  Server verifies signed webhook.
6.  Entitlements activate only after verified successful payment.
7.  Failed/cancelled/refunded/expired states update access correctly.
8.  User can cancel and view renewal/status.
9.  Cancellation does not erase reviews or change reputation.
10. Verified Agency add-on is independently managed where applicable.

### K. Admin application review

1.  Admin signs in with MFA.
2.  Opens pending applications.
3.  Reviews applicant data and required evidence.
4.  Checks role eligibility and guardian requirements.
5.  Approves, rejects, or requests information with a reason.
6.  System records reviewer, timestamp, status, and reason.
7.  Applicant receives safe notification.
8.  Approval does not activate paid entitlements until subscription is
    completed.

## 9. Role-specific dashboards

-   **Freelance Model:** agency search, saved shortlist, recently
    viewed, published reputation, membership status, privacy settings.
    No review or financial-report controls.
-   **Represented Model:** agency discovery, profile, own agency
    reviews/statuses, financial reports/totals, received/outstanding
    overview, notifications, subscription.
-   **Mother Agency:** agency discovery/comparison, saved partners,
    submitted local-agency and eligible model reviews, verification,
    permitted intelligence, organisation/team profile.
-   **Local Agency:** profile completion, verification, review
    responses, eligible model reviews, analytics, membership/add-on
    status.
-   **Photographer / Brand-Client:** verification, configured membership
    status, eligible model collaborations, model review
    submissions/statuses. No agency-review feature.
-   **Admin:** applications, verification, moderation, disputes/appeals,
    claims, billing, abuse/risk alerts, audit log. Data access must be
    role-limited.

## 10. Data model

Use PostgreSQL with foreign keys, indexes, constraints, migrations, and
auditable state transitions.

Suggested entities: `users`, `user_roles`, `model_profiles`,
`agency_profiles`, `agency_representatives`, `photographer_profiles`,
`brand_client_profiles`, `memberships`, `subscription_records`,
`verification_records`, `guardian_relationships`, `guardian_consents`,
`professional_relationships`, `agency_reviews`, `model_reviews`,
`review_responses`, `review_evidence`, `review_disputes`,
`review_appeals`, `booking_records`, `financial_reports`,
`financial_report_items`, `financial_transactions`,
`financial_evidence`, `campaign_records`, `brand_associations`,
`saved_agencies`, `notifications`, `support_cases`, `admin_actions`,
`audit_logs`, `policy_versions`, `consent_records`.

Data rules: - A user may have multiple roles only if explicitly
approved; permissions never inferred from profile fields. - Role
approval, verification, and subscription status are separate
records/states. - Evidence metadata is separate from private file bytes;
store private storage keys, not public evidence URLs. - Reviews
reference reviewer, target, allowed review direction, relationship
record, status, timestamps, and moderation history. - Money uses decimal
numeric types, never floating point; preserve ISO 4217 currency. -
Sensitive changes create immutable audit/event records. - Separate
public profile fields from private identity, guardian, contact, and
financial fields. - Support lawful deletion/retention workflows. -
Enforce ownership and row-level access on the server.

## 11. API and server-side business rules

Create versioned, documented APIs for authentication, applications,
approvals, profiles, directory/search, agency claims, verification,
guardian consent, professional relationships,
reviews/responses/disputes/appeals, financial reports/evidence,
aggregate intelligence, subscriptions/webhooks, notifications, and
admin/audit.

Critical rules: - Pending/rejected applicants cannot access member
endpoints. - Paid entitlements require an active subscription. -
Freelance Models cannot submit reviews or financial reports. -
Represented Models cannot submit model reviews. - Photographers and
Brand/Clients can review only models. - Mother Agencies can review local
agencies and eligible models only with verified relationships. - Local
Agencies can review models only with verified relationships. - No
self-review, own-organisation review, or unauthorised target type. -
Minor-sensitive actions require guardian approval. - Private evidence is
available only to authorised reviewers and uploader/guardian as
appropriate. - Review publication requires configured verification and
moderation gates. - Paid status cannot change moderation or
reputation. - Payment entitlements are updated from verified webhooks,
not client-side redirects. - Sensitive admin actions and state
transitions are audit logged.

## 12. Reputation, search, and ranking

Reputation calculations must be transparent and
manipulation-resistant: - Display eligible published review count
alongside averages. - Show category breakdowns, not only an unexplained
single score. - Exclude pending, rejected, removed, and unverified
submissions from public scores. - Define how edited, disputed, and
appealed reviews affect aggregates. - Avoid rankings when evidence
volume is too low. - Use minimum sample-size thresholds. - Label
verified, self-reported, estimated, and aggregate data. - Payment, paid
add-ons, advertising, and founder relationships must not affect
reputation. - Never silently bury negative reviews or boost paying
agencies. - Provide correction and appeal mechanisms.

Search sorting may use relevance, location, category, and selected
filters. Reputation sorting must be explainable and payment-independent.

## 13. Subscription and pricing

Confirmed prices:

  Account/product                  Price
  ------------------------ -------------
  Freelance Model            €5.99/month
  Represented Model          €5.99/month
  Mother Agency              €5.99/month
  Verified Agency add-on     €9.95/month

Photographer and Brand/Client prices are not finalised. Keep
configurable and do not fabricate prices. Local Agency base membership
applicability also remains to be confirmed.

Billing requirements: - Monthly recurring subscriptions. - Clear price,
interval, renewal, cancellation, and tax disclosure before purchase. -
Secure hosted checkout or provider-approved payment elements. - Signed
webhook verification. - States: pending, active, past due, cancelled,
expired, refunded (trial only if later approved). - Cancellation/renewal
management, receipts, billing history. - Configurable grace period and
refund workflow for authorised billing admins. - Never store card
numbers or CVV. - Never activate entitlements from a frontend redirect
alone. - Cancellation never removes reviews or changes reputation.

Review app-store billing requirements before selling subscriptions
inside future iOS/Android apps.

## 14. Privacy, security, and legal

### Security baseline

-   HTTPS everywhere; secure password hashing and account recovery.
-   MFA for administrators; offer MFA to members.
-   RBAC, least privilege, server-side authorisation for every protected
    operation.
-   Rate limiting and abuse detection.
-   Protections against CSRF, XSS, SQL injection, SSRF, and unsafe file
    uploads.
-   Content Security Policy and secure headers.
-   Private object storage with short-lived signed access links.
-   File type/size validation and malware scanning where available.
-   Encryption in transit and at rest.
-   Secret management and rotation.
-   Backups and tested restore procedures.
-   Audit logs, monitoring, incident response.
-   Session revocation and dependency/vulnerability scanning.

### Privacy baseline

-   Collect only data necessary for defined purposes.
-   Explain purposes and legal bases in privacy notices.
-   Provide access, correction, export, deletion, and consent-withdrawal
    processes as applicable.
-   Separate public profile data from private identity and financial
    data.
-   Never expose identity documents, contracts, invoices, bank details,
    private messages, guardian data, or internal moderation notes.
-   Redact third-party personal information from evidence.
-   Define retention with counsel.
-   Use privacy-safe analytics and cookie consent.
-   Do not sell personal data.
-   Do not use minors' data for advertising or unrelated profiling.

### Mandatory legal review before launch

Obtain qualified counsel review for GDPR and national privacy laws;
DSA/platform obligations where applicable;
defamation/review/right-of-reply laws; children's data and guardian
consent; consumer subscriptions/cancellations/refunds; cross-border
transfers; talent representation and agency regulations;
copyright/image/portfolio permissions; and all terms, privacy, cookies,
moderation, evidence retention, and dispute policies. This specification
is not legal advice and implementation alone does not establish
compliance.

## 15. Accessibility, internationalisation, performance, and SEO

### Accessibility

Target WCAG 2.2 AA: semantic HTML, keyboard navigation, visible focus,
accessible labels/errors, sufficient contrast, reduced motion,
accessible tables/charts, status not communicated by colour alone,
screen-reader-friendly dialogs and validation, meaningful alt text.

### Internationalisation

-   Translation-ready UI; do not hard-code copy into components.
-   Locale-aware dates, numbers, and currencies.
-   Store timestamps in UTC and display in member locale.
-   Preserve original currency values; never silently convert.
-   Prepare multiple languages; English may be initial language unless
    product owner confirms otherwise.
-   Do not assume every member is in the EU.

### Performance and SEO

-   SEO for public pages only.
-   Never index private model profiles, dashboards, moderated reviews,
    financial reports, or evidence.
-   Use SSR/SSG where appropriate, optimise images/fonts, lazy-load
    non-critical media, paginate large datasets, monitor Core Web
    Vitals.
-   Graceful empty, offline, timeout, and retry states.

## 16. Content and interaction requirements

Use clear, neutral, professional microcopy. Avoid sensational language,
accusations, or guarantees of safety/payment.

Status labels should include: Application received; Under review; More
information required; Approved --- membership activation required;
Membership active; Verification pending; Verified identity; Verified
business; Relationship evidence required; Review under moderation;
Published; Disputed; Appeal submitted; Report under review; Report
verified; Subscription past due; Subscription cancelled.

Every important form needs a purpose/privacy explanation,
required/optional labels, inline validation, save-draft where practical,
confirmation for irreversible actions, and accessible success/failure
messages.

Never use fake testimonials, fake review counts, invented agencies,
fabricated ratings, brand relationships, or market statistics in
production. Development seed data must be synthetic and clearly
labelled.

## 17. Admin and operational tooling

Admin queues: applications; identity/business/guardian verification;
agency claims; professional relationships; review moderation;
disputes/appeals; abuse reports; billing support.

Each queue needs search/filter, authorised detail view,
approve/reject/request-information/restrict/escalate actions, mandatory
reason for sensitive decisions, internal notes separate from
member-visible messages, evidence access logging, assignment/status
tracking, and decision history.

Never silently edit a member review or financial report. Corrections
must be auditable.

## 18. Analytics

Internal metrics may include application volume/status by role, approval
and verification time, review submission/publication, disputes/appeals,
report submission/verification, subscription
activation/renewal/cancellation/payment failure, directory search usage,
performance, and errors.

Restrict analytics by role. Do not expose identifiable or small-cohort
data publicly. Do not incentivise approval volume at the expense of
verification quality.

## 19. Testing plan

### Unit tests

Role permissions; review direction matrix; subscription entitlements;
financial arithmetic; currency validation; reputation aggregates;
guardian consent; privacy visibility.

### Integration tests

Application and admin approval; identity verification; checkout and
webhook; evidence submission/moderation; disputes/appeals; financial
report submission/amendment; private evidence access; notifications.

### End-to-end tests

Complete every journey in Section 8 on desktop/tablet/mobile. Test
keyboard navigation, light/dark themes, failed payment, expired
subscription, cancellation, underage account without guardian (must
block), role misuse (must block server-side), and unauthorised
private-file/profile access.

### Security tests

IDOR/broken object authorisation, privilege escalation, file-upload
abuse, rate-limit bypass, session/recovery weaknesses, webhook signature
validation, and private evidence leakage through
logs/APIs/search/analytics.

## 20. Acceptance criteria / definition of done

1.  Public pages, directory, trust and legal pages are responsive.
2.  MAD. design system and both themes are implemented.
3.  Every account type has distinct application and permissions.
4.  Every membership requires manual approval before member access.
5.  Approval and paid subscription are separate.
6.  Confirmed prices are correct; unconfirmed prices are not invented.
7.  Freelance Models are paid read-only and cannot review or submit
    financial reports.
8.  Represented Models can review agencies and submit their own
    financial reports only after approval/verification.
9.  Mother Agencies can review eligible local agencies and models only
    with verified relationships.
10. Local Agencies can review eligible models only with verified
    relationships.
11. Photographers and Brand/Clients can review only models.
12. Review evidence is private and publication is moderated.
13. Model reviews assess professional conduct only; no
    appearance/body-rating fields.
14. Right of reply, dispute, and appeal workflows exist.
15. Paid status cannot influence ratings, moderation, ranking, or
    removal.
16. Under-18 applicants use guardian safeguards.
17. Minor profiles and data use privacy-first defaults.
18. Financial reports distinguish gross, invoiced, received,
    outstanding, deductions, and net.
19. Aggregate intelligence suppresses small cohorts and individual
    information.
20. Private files are inaccessible to unauthorised users.
21. Admin access uses MFA, role separation, and audit logs.
22. Sensitive server-side actions are authorised and logged.
23. Webhooks, not frontend redirects, control payment entitlements.
24. Accessibility target is met with no critical keyboard/screen-reader
    blockers.
25. No fake production data or fabricated claims.
26. Legal review is completed before public launch.
27. Automated tests cover the permission matrix and critical journeys.
28. Monitoring, backups, incident response, and support processes are in
    place.

## 21. Recommended implementation phases

1.  **Product foundation:** confirm unresolved decisions, permission
    matrix, photographer/brand pricing and entitlements, Local Agency
    base fee, review/evidence/guardian/retention policies, design
    system, sitemap.
2.  **UX/UI and architecture:** responsive public/member/admin designs,
    journeys and state diagrams, schema, API contracts, permission
    middleware, private storage, audit architecture.
3.  **Core platform:** authentication, applications, approvals,
    profiles, directory, dashboards, subscriptions, admin queues.
4.  **Trust and finance:** relationship verification,
    reviews/moderation, replies/disputes/appeals, financial
    reports/evidence, privacy-safe aggregates.
5.  **Hardening and beta:** accessibility, security, performance,
    privacy, end-to-end tests, legal review, private beta.
6.  **Launch:** monitoring, backups, support/moderation staffing,
    incident readiness, controlled rollout.

Previous planning estimated approximately **20--29 weeks** for a full
product depending on team size, integrations, legal review, and
moderation/verification depth. This is indicative, not a delivery
guarantee.

## 22. Instructions to the AI website generator / development team

Build a real, data-backed product, not static mockup pages.

1.  Read this entire document before generating code.
2.  First produce an architecture plan, sitemap, database schema, and
    implementation checklist.
3.  Implement the MAD. design system before individual pages.
4.  Build public website, authenticated application, and admin area as
    distinct permissioned surfaces.
5.  Implement real database-backed workflows for applications,
    approvals, subscriptions, reviews, reports, and disputes.
6.  Enforce all permissions server-side and add automated tests for the
    permission matrix.
7.  Build guardian/minor flow before enabling minor registrations.
8.  Build evidence, moderation, right-of-reply, dispute, and appeal
    workflows before public reviews.
9.  Build financial reporting with precise decimal arithmetic and
    privacy-safe aggregation.
10. Integrate payments using verified webhooks and configurable prices.
11. Add accessible loading, empty, error, success, and confirmation
    states to every workflow.
12. Use only synthetic, clearly labelled development data.
13. Do not fabricate agencies, ratings, testimonials, brand
    relationships, or financial benchmarks.
14. Keep sensitive files private; enforce access through
    server-authorised short-lived links.
15. Provide migrations, `.env.example`, setup/deployment instructions,
    test commands, and an administrator guide.
16. Before completion, run tests and provide a checklist of completed
    requirements, known limitations, and unresolved decisions.
17. Do not claim legal compliance merely because privacy features exist;
    identify required legal reviews.

### Required deliverables

-   Responsive production-ready website.
-   Authenticated role-based web application.
-   Admin dashboard.
-   Design system and reusable components.
-   Database schema and migrations.
-   API documentation.
-   Implemented role/permission matrix.
-   User journeys and workflow states.
-   Payment integration and webhook handling.
-   Private evidence storage.
-   Automated tests.
-   `.env.example` and deployment guide.
-   Admin/moderation operations guide.
-   Security/privacy implementation notes.
-   Launch checklist and known-issues register.

## 23. Product decisions to confirm before launch

These items were not fully finalised and must remain configurable or
marked pending: 1. Photographer monthly price and exact entitlements
beyond model-only reviews. 2. Brand/Client monthly price and exact
entitlements beyond model-only reviews. 3. Whether Local Agency requires
€5.99 base membership or can buy €9.95 Verified Agency independently. 4.
Whether any account other than Represented Model and Mother Agency may
submit financial reports. 5. Exact public visibility rules for model
profiles and model reviews. 6. Evidence acceptance criteria and
retention periods by jurisdiction. 7. Minimum cohort thresholds for
aggregate financial intelligence. 8. Subscription grace periods,
refunds, tax display, and cancellation timing. 9. Launch languages and
supported countries. 10. Final legal entity, terms, privacy notices, and
child-safety policy wording.

Do not invent answers. Implement configuration and sensible blocked
states until the product owner confirms them.

------------------------------------------------------------------------

## 24. Final product standard

MAD. must earn trust through consistent rules, transparent information,
secure evidence handling, and fair governance. The experience should
feel like a premium professional industry directory while the underlying
system behaves like a carefully controlled reputation and
financial-intelligence platform.

**MAD. --- MODEL AGENCIES DIRECTORY**\
**Transparency. Reputation. Accountability.**\
**by VÈLISHE MODEL MANAGEMENT**
