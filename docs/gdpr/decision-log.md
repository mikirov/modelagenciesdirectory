# Decision log

Every open fact has an owner, a status and a target date. A public policy must not assert an open item as settled. Update this log when counsel or the operator decides.

| # | Decision | Why it matters | Owner | Status | Target date | Resolution |
| 1 | Statutory DPO required? | Determines the privacy contact and internal escalation | super_admin | open | before launch | Public contact is `SUPPORT_EMAIL` regardless. Counsel decides whether a DPO is required. |
| 2 | EU representative required? | A non-EU controller needs one; an EU controller does not | super_admin | open | before launch | Working assumption: not required because the controller is established in the EU. Counsel to confirm. |
| 3 | Email provider and DPA | Email carries account and case messages | super_admin | open | before launch | `docs/PLAN.md` names Zoho. Confirm the live SMTP provider and the signed terms. |
| 4 | DPAs and SCCs for Vercel, Railway, Stripe, Zoho, Google and Apple | Processors and transfers must have a lawful basis and safeguards | super_admin | open | before launch | Collect signed DPAs and SCCs; record the mechanism in `processors-and-transfers.md`. |
| 5 | Article 6 bases and Article 9 conditions | The privacy notice and processing record depend on them | super_admin with counsel | open | before launch | Proposals are in `lawful-bases.md`; counsel confirms each. |
| 6 | Controller or processor for user content | Changes the notice, the RoPA and the remedies available to members | super_admin with counsel | open | before launch | Working assumption: MAD. is controller for review and evidence content. |
| 7 | DSA applicability | Determines notice-and-action, reasons, complaints and reporting duties | super_admin with counsel | open | before launch | Assessment is in `dsa.md`. Counsel decides. |
| 8 | VAT display | Consumers need the total price before confirming | operator | decided | 2026-12-16 | Updated 2026-12-27: consumer prices are shown VAT included, pending the accountant's confirmation of the VAT registration type. This replaces the 2026-12-16 position that prices exclude VAT. Stripe tax-inclusive pricing is still a launch prerequisite. Counsel to confirm consumer-law sufficiency. |
| 9 | Retention periods | Over-retention and premature deletion are both risks | super_admin with counsel | open | before launch | Since 2026-12-27 the public notice states the periods in `retention-schedule.md`. Most are enforced by manual review only. The lawyer's review and an automatic deletion job are open. |
| 10 | Accounting retention under Bulgarian law | Invoices and accounting records may have a statutory period | billing_admin with counsel | open | before launch | Proposed 10 years; confirm the exact rule and how it interacts with erasure. |
| 11 | Liability, governing law and forum | The terms must not overreach or mislead consumers | operator with counsel | decided | 2026-12-16 | Bulgarian law and the controller's courts; consumer protections preserved; no liability cap in public text. Counsel confirms. |
| 12 | CPDP notifications before launch | Some processing or roles may require a filing | super_admin | open | before launch | Check whether any notification is required. |
| 13 | DPIA mandatory? Who signs? | A DPIA may be required before launch or before under-18 registration opens | super_admin with counsel | open | before launch | Screening and assessment are in `dpia.md`; counsel confirms. |
| 14 | Under-18 registration opening | Determines whether children's data is processed at all | operator | open | not scheduled | Registration stays closed until the legal review, DPIA and guardian process are approved. |
| 15 | Controller name and address in each policy; founder disclosure | Identity and transparency requirements | operator with counsel | decided | 2026-12-16 | Use the entity details in `lib/entity.ts`; the founder relationship is disclosed in the terms. Counsel confirms the wording. |
| 16 | Refund when MAD. closes an account without a breach | Keeping payment for time not provided is a consumer-law risk | operator | decided | 2026-12-27 | Unused paid days are refunded in proportion. The admin refund button refunds in full only, so staff make this refund in Stripe and end the subscription there. |

## How to use this log

- Set a status to `decided` only when the resolution is written and the owner agrees.
- Record the date and the document that carries the decision.
- If a decision changes a public policy, update the policy in the same change set and publish a new version.
- Do not put personal data, private addresses or secrets in this log.
