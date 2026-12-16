# Data protection compliance policy

## Controller

The controller is the company identified in `lib/entity.ts` and in the public terms of use. The public contact for privacy and data protection is the address configured in `SUPPORT_EMAIL`.

No statutory data protection officer has been appointed. The super administrator acts as privacy lead until counsel decides whether a DPO is required. That decision is tracked in `decision-log.md`.

## Principles

MAD. processes personal data according to the GDPR principles:

- Lawfulness, fairness and transparency. Each processing activity has a documented basis and a public explanation.
- Purpose limitation. Data collected for verification or moderation is not reused for advertising or unrelated profiling.
- Data minimisation. The system asks for what verification, moderation and billing require, and no more.
- Accuracy. Members can correct their own data; staff record decisions with reasons.
- Storage limitation. `retention-schedule.md` sets a period for every category.
- Integrity and confidentiality. Access is server-side, files are encrypted, and important actions are logged.
- Accountability. This pack, the audit log and the decision log show how the rules were applied.

## Accountability

The operator maintains:

- the record of processing in `record-of-processing.md`;
- the retention schedule in `retention-schedule.md`;
- the processor and transfer register in `processors-and-transfers.md`;
- the breach log required by `breach-response.md`;
- the decision log in `decision-log.md`;
- the counsel review record in `review-checklist.md`.

The audit log is append-only. It records who did what, when and why, without dates of birth, guardian details, evidence or amounts.

## Roles and responsibilities

| Role | Data protection responsibility |
| super_admin | Owns this pack, acts as privacy lead, approves policies and settings, reviews processors and transfers, approves breach notifications |
| membership_reviewer | Handles applications and account data with minimisation; routes privacy requests to the privacy lead |
| verification_reviewer | Handles identity, business, guardian and relationship evidence; opens only the files needed for the decision |
| content_moderator | Applies the review rules; does not use special-category material beyond moderation; keeps evidence private |
| case_reviewer | Handles disputes and appeals; does not decide a case they are connected to |
| billing_admin | Handles membership and payment data; never sees card numbers; does not use payment status in moderation or ordering |

Staff must not decide a case about themselves, their agency, a person they represent, or a young member they are guardian of. The code enforces the self and guardian checks; agency and representation conflicts are handled by staff review and the permission checks.

## Privacy by design and by default

- Reviews show the writer's account type, not their name.
- There is no private messaging between members.
- Evidence and identity documents are visible only to the owner and the staff who decide the case; every opening is logged.
- Files are encrypted before storage, and private links are short-lived and bound to one person.
- Young members are hidden by default, have no age or contact details shown, and cannot be contacted through MAD.
- The permission matrix is server-side and tested for every role.
- The site sets four cookies and stores nothing else in the browser.

## Data protection impact assessments

A DPIA is required where processing is likely to result in a high risk to rights and freedoms, in particular for large-scale special-category data, systematic monitoring, or vulnerable people. `dpia.md` contains the screening and assessment for the review platform and any processing involving under-18s. The super administrator approves the assessment and records the decision in `decision-log.md`.

## Processors

Processors act only on documented instructions. The register in `processors-and-transfers.md` records each provider, the data shared, the contract status and the transfer mechanism. A processor is not used for a new purpose without updating the register and, where required, the public notice.

## International transfers

Where a provider is outside the European Economic Area, the transfer relies on an adequacy decision or the European Commission's standard contractual clauses, with a transfer impact assessment where required. The register records the mechanism for each provider. A copy of the safeguards is available on request through `SUPPORT_EMAIL`.

## Breach handling

Any suspected personal data breach follows `breach-response.md`. The privacy lead records the time of discovery, contains the breach, assesses the risk, decides whether to notify the supervisory authority within 72 hours, and decides whether to tell affected people. The super administrator approves the notification. Every breach is logged even when notification is not required.

## Training

Staff with access to personal data receive induction training on this pack, the permission matrix, evidence handling, children's safeguards, phishing and incident reporting. Training is repeated annually and after a material change. The super administrator records attendance.

## Monitoring and annual review

The super administrator reviews this pack annually and after any material change. The review checks:

- the record of processing against the current schema and providers;
- the retention schedule against the jobs that actually run;
- the processor register against signed contracts and sub-processor lists;
- access reviews for staff roles;
- the breach log and any open decision in `decision-log.md`;
- the public policies against the code and this pack.

The review is recorded in git and, where a decision changes, in `decision-log.md`.
