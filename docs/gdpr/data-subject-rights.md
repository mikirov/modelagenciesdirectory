# Data subject rights procedure

## Rights and routes

| Right | In-account route | Operation | Notes |
| Access | Settings, Privacy, Download a copy | `POST /account/export` | Produces a portable JSON file; logged as a closed data request |
| Rectification | Profile and settings; correction request for fixed data | `POST /data-requests` with kind `correction` | Member can change most fields directly |
| Erasure | Settings, Privacy, deletion request | `POST /data-requests` with kind `deletion`; staff completes in the data request queue | Blockers apply |
| Restriction | Settings, Privacy, restriction request | `POST /data-requests` with kind `restriction` | Staff pause the identified processing after the request; the member states what should pause |
| Objection | Write to `SUPPORT_EMAIL` and state what the objection is about | Manual handling by the privacy lead, recorded in the data request queue as a restriction or a documented note | Applies to legitimate-interests processing; no automatic objection kind exists |
| Portability | Download a copy | `POST /account/export` | Same portable file |
| Withdrawal of consent | Profile visibility, guardian settings, support | Consent settings and `POST /data-requests` | Earlier processing stays lawful |

A person without an account writes to `SUPPORT_EMAIL` with the request, the page, agency or email address it concerns, and a contact route.

## Identity verification

- A signed-in member is normally sufficient.
- Ask for more only where there is real doubt, and delete what was sent for verification afterwards.
- A guardian acting for a young member is checked against the verified guardian relationship.
- Do not ask for identity documents unless the request cannot be handled otherwise.

## Deadlines

- Acknowledge the request.
- Answer within one month.
- If complex, extend by two further months and tell the person within the first month, with the reason.
- Requests are free. Refuse or charge only where requests are manifestly unfounded or excessive, and record the reason.

## Guardian requests

A verified guardian can exercise access, correction, restriction, objection and deletion for a young member. A guardian who withdrew consent can still ask for deletion or restriction unless another guardian has taken over. At 18, control passes to the member.

## Erasure blockers

The code refuses a deletion while:

- a membership is active, past due, or a checkout could still start a subscription;
- a dispute or appeal is open, or a financial report is disputed;
- the person is a guardian of a young member whose account is not settled;
- the person holds a staff role.

The member is told what has to be settled first.

## Exemptions

Some records stay after erasure, without the person's name: published reviews and decisions, submitted financial reports, proof of consent, invoices and accounting records, and the audit log. The reasons are in `retention-schedule.md` and the public data requests policy. A request that conflicts with another person's rights is answered with the reasons and the complaint route.

## Response templates

Keep templates short and factual:

- Acknowledgement: what was received, the date, and when to expect an answer.
- Clarification: what is missing and why it is needed.
- Extension: the reason and the new date.
- Completion: what was done, what was kept and why, and how to complain.
- Refusal: the legal ground, the reasons, and the complaint route to the supervisory authority and the courts.

## Logging

Record every request in `data_requests` and the audit log: kind, status, handler, decision, date and any extension. Do not copy the request's sensitive content into the audit log. A staff member must not handle a request about themselves, their agency, a person they represent, or a young member they are guardian of.
