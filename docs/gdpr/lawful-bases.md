# Lawful bases and Article 9 conditions

Every conclusion in this document is `proposed — counsel to confirm` until `decision-log.md` records approval.

## Article 6 map

| Processing | Proposed basis | Why |
| Account, sign-in, membership features | Contract, Article 6(1)(b) | The member asks for the service, and the account cannot exist without it |
| Applications, verification and relationships | Contract; legitimate interests, Article 6(1)(f) | The member applies, and the directory depends on genuine people and relationships |
| Guardian and under-18 processing | Legal obligation, Article 6(1)(c); consent, Article 6(1)(a); legitimate interests | Child protection duties, guardian control, and the interests of the young person |
| Reviews, replies and moderation | Contract; legitimate interests | The member submits content, and the public interest in reliable information supports publication |
| Disputes, appeals and legal claims | Legitimate interests; legal claims | Deciding a case and defending a legal claim |
| Financial reports and invoices | Contract; legal obligation | The member keeps records, and accounting law requires retention |
| Directory listings and claims | Legitimate interests | A public directory of agencies serves models and the public |
| Saved and viewed agencies | Contract; legitimate interests | The member asks for a shortlist; aggregate counts help the directory |
| Support and abuse reports | Contract; legitimate interests; legal obligation | Answering the member and acting on illegal content |
| Security, rate limits and audit | Legitimate interests; legal obligation where required | Protecting the service and proving decisions |
| Leaked-password check | Legitimate interests | Known passwords are the easiest way into an account, and only a hash prefix is sent |
| Block lists | Contract; legitimate interests | The member asks for the block, and it protects members |
| In-app purchases | Contract; legal obligation | Access depends on the purchase, and accounting law requires records |
| Phone notification tokens | Contract | The member registers the phone for notifications in the app |
| Data subject requests | Legal obligation | The GDPR requires a response |
| Cookies | Strictly necessary or functional | The current cookies are required for sign-in, security or a display choice |
| Aggregate page views and speed | Legitimate interests | Understanding use and performance without advertising or profiling |

## Article 9 conditions

Reviews must not contain health, ethnicity, beliefs, sexuality, private life or similar material, and the content checks refuse it. Some identity documents, evidence, abuse reports, disputes, support messages or free text may nevertheless reveal special-category data.

Proposed approach:

- Do not collect special-category data for its own sake. Ask for the least that proves the point, and let members cover amounts and other people's details.
- Where sensitive material appears in a dispute, appeal or legal claim, rely on Article 9(2)(f), legal claims.
- Do not rely on explicit consent under Article 9(2)(a): the site never asks for it. A feature that needs it has to collect and record that consent first, and the privacy notice has to be updated before launch of the feature.
- Otherwise restrict the material, redact it, or refuse the content. Do not use it for profiling or advertising.

Counsel must confirm the condition for each category and whether any Article 9(2)(g) substantial-public-interest condition applies to child protection.

## Legitimate interests assessments

Each assessment states the interest, the necessity, the balancing test and the safeguards.

### Security and abuse prevention

- Interest: protect accounts, evidence, payments and the service from takeover, fraud, spam and denial of service.
- Necessity: IP address, user agent, attempt counters, audit and file access logs are the minimum needed to detect and investigate abuse.
- Balancing: people expect a secure service; logs are role-limited, kept for a limited period, and do not contain dates of birth, guardian details, evidence or amounts.
- Safeguards: short retention, access control, append-only audit, no advertising use, right to object.
- Conclusion: legitimate interests override, subject to counsel confirmation.

### Trust and verification

- Interest: keep fake accounts, invented relationships and bought reviews out of the directory.
- Necessity: applications, identity and professional proof, relationship evidence and decisions.
- Balancing: verification is the core promise to members; documents are private, encrypted and seen only by the reviewer who needs them.
- Safeguards: data minimisation, private-by-default evidence, short-lived links, access logging, correction and erasure rights.
- Conclusion: legitimate interests override, subject to counsel confirmation.

### Public directory listings

- Interest: models and the public can find and compare agencies.
- Necessity: business name, location, description, markets, website and contact route.
- Balancing: agencies expect to be listed; personal data is limited to what the business publishes, and an agency can correct or object.
- Safeguards: correction and removal route, objection right, no special-category data, no private contact details.
- Conclusion: legitimate interests override, subject to counsel confirmation.

### Review publication

- Interest: reliable, documented accounts of professional conduct help models choose agencies and agencies improve.
- Necessity: review text, scores, account type and moderation history.
- Balancing: reviews can affect work, so authorship is pseudonymous, evidence is private, moderation is human, and both sides can reply, dispute and appeal.
- Safeguards: conduct-only rules, no appearance or private-life content, right of reply, dispute and appeal, payment never influences publication.
- Conclusion: legitimate interests override, subject to counsel confirmation.

### Aggregate statistics

- Interest: show industry patterns without exposing individuals.
- Necessity: verified financial reports, aggregated and published only above the configured minimum group size.
- Balancing: small groups are suppressed; no names or identifying combinations are published.
- Safeguards: minimum group size, aggregation, no re-identification attempts.
- Conclusion: legitimate interests override, subject to counsel confirmation.

### Directory listings built from public sources

- Interest: an agency can be found before it claims its listing.
- Necessity: public business name, location, website and description.
- Balancing: the agency can claim, correct or object; the listing is marked unclaimed; no private individual is targeted.
- Safeguards: claim and correction route, objection right, removal on request where required.
- Conclusion: legitimate interests override, subject to counsel confirmation.

## Consent records

- Policy acceptance is recorded in `consent_records` with the policy slug, version and time.
- Guardian choices are recorded in `guardian_consents`; `account` and `data_processing` are required for a young member's account, while `profile_visibility`, `financial_reports` and `reviews` are optional.
- Consent can be withdrawn at any time. Withdrawal does not affect processing carried out before it.
- Consent is not used where another basis applies, and it is never a condition for a required feature.

## Special-category data

| Source | Examples | Proposed handling |
| Identity or business documents | Photo, nationality, date of birth | Verify only; do not infer or record ethnicity, health or beliefs |
| Relationship, review and dispute evidence | Contracts, messages, medical or family detail | Accept only what proves the point; redact where possible; use for the case only |
| Abuse reports and support messages | Harm, threats, health or family circumstances | Use to protect people and act on the report; share only with those who need it |
| Free text in applications or profiles | Optional biography or experience | Moderate for prohibited content; do not build profiles |

## Controller and processor roles

MAD. is the controller for platform data, including review and evidence content that it decides to publish, moderate or use in a case. Agencies and brands are not processors for content they submit; they act as independent users of the service. A provider that hosts, stores, pays or sends email acts as a processor under a contract.

Counsel must confirm this analysis, especially for user-generated content and for any provider that determines its own purposes.
