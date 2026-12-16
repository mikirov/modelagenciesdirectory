# Data protection impact assessment

## Screening

Answer each question. A yes does not automatically require a DPIA, but it requires a recorded reason.

| Question | Answer |
| Does the processing involve systematic and extensive evaluation, scoring or profiling? | No automated decision with legal or similarly significant effect. Scores come from published reviews. |
| Is special-category data processed at scale? | Reviews prohibit it; identity documents, evidence, abuse reports and free text can reveal it. Volume is limited to verification and cases. |
| Is data of vulnerable people processed? | Yes, if under-18 registration opens; it is closed today. |
| Is the processing innovative or uses new technology? | No beyond standard web, payment and encrypted storage. |
| Does it prevent people from exercising a right or using a service? | A paid membership gates directory features; free access, reviews about oneself, replies and disputes remain. |
| Is there systematic monitoring? | No advertising or cross-site tracking. Aggregate page views and speed are measured without cookies. |
| Is data matched or combined from different sources? | No matching for profiling. Public agency data may be combined into a listing. |
| Is data transferred outside the EEA? | Possibly, through providers. See `processors-and-transfers.md`. |

Screening conclusion: a DPIA is required for any processing of under-18 data before registration opens. A DPIA for the review and evidence platform is recommended and is recorded below. Counsel confirms both conclusions in `decision-log.md`.

## Processing description

- Members apply, are verified, document relationships, write reviews, reply, dispute and appeal.
- Evidence can contain contracts, invoices, messages and identity documents.
- Reviews can affect work and reputation.
- A guardian controls a young member's account if registration opens.
- Providers host, store, pay, email and measure aggregate use.

## Necessity and proportionality

- Verification is necessary because the directory's value depends on genuine relationships.
- Evidence is limited to what proves the relationship; members are told to cover amounts and other people's details.
- Reviews are pseudonymous; the public sees the account type, not the name.
- Publication is moderated by a person, with reply, dispute and appeal.
- Retention is limited by `retention-schedule.md`.
- Payment never affects moderation, scores or ordering.

## Risks to rights and freedoms

| Risk | Likelihood | Severity | Mitigation |
| Evidence exposed to the other side or to the public | Low if controls hold | High | Encryption, short-lived links, role-limited access, access log, no automatic sharing |
| Reviewer identified from review text | Medium | High | Pseudonymous authorship, conduct-only rules, moderation, warning to writers |
| Special-category data in free text | Medium | High | Automatic refusal of appearance comments, moderation, redaction, refusal of sensitive content |
| Young member contacted or exposed | Low while registration is closed | Very high | Registration closed, guardian control, hidden profile, no messaging, stricter moderation |
| Account takeover exposes private data | Medium | High | MFA for staff, session revocation, rate limits, suspension, audit |
| Provider or transfer risk | Medium | Medium | Contracts, SCCs, transfer assessment, minimisation |
| Unjustified restriction of a review | Medium | Medium | Human decision, reasons, dispute, appeal, payment independence |
| Over-retention of evidence | Medium | Medium | Retention schedule, erasure workflow, annual review |

## Safeguards

- Server-side permission matrix and role-limited staff access.
- Encrypted files, short-lived links, access logging.
- MFA for staff, scrypt passwords, rate limits, session revocation.
- Pseudonymous reviews, human moderation, reply, dispute and appeal.
- Guardian verification and hidden-by-default profiles.
- Retention schedule and erasure workflow.
- Processor contracts, transfer assessments and security review.
- Audit log and decision log.

## Residual risk

Residual risk is assessed as acceptable for the review platform subject to counsel confirmation and to the safeguards being operated. Residual risk for under-18 processing is not accepted until registration opens with a completed DPIA, a tested guardian process and counsel approval.

## Decision and sign-off

- Review platform: recommended DPIA, sign-off open — counsel to confirm.
- Under-18 processing: DPIA required before registration opens, sign-off open.
- Sign-off owner: super administrator, after counsel review.

## Review date

Review before launch, before under-18 registration opens, after a material change, and at least annually.
