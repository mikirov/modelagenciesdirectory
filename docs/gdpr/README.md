# GDPR compliance pack

This directory holds MAD.'s internal data protection documents. It is not published on the website.

## Purpose

The pack records how MAD. meets its obligations under the EU General Data Protection Regulation (GDPR), the Bulgarian Personal Data Protection Act and related ePrivacy and consumer rules. It supports the operator, staff, counsel and auditors, and it gives the public policies in `content/legal.ts` a documented basis.

## Audience

- The operator and super administrators.
- Staff with the roles listed in `compliance-policy.md`.
- Qualified counsel reviewing the public policies.
- An auditor or supervisory authority asking how a decision was made.

## Owner and review cadence

The super administrator owns the pack. Review it at least once a year, after any material change to the service, after a personal data breach, and whenever a processor or transfer changes. Record each review in git.

## How this pack relates to public policies

Public text lives in `content/legal.ts` as drafts. A lawyer-reviewed version is published through Admin > Policies, and only a version marked `legallyReviewed` is indexed by search engines. This pack carries the detailed decisions that the public text summarises. When the public text changes, change the supporting document in the same change set.

## No personal data

This pack must not contain customer names, email addresses, dates of birth, evidence, secrets or personal data of any kind. Refer to roles, systems and data categories. Use `SUPPORT_EMAIL` for the public contact.

## Document index

| File | What it covers |
| README.md | This introduction |
| compliance-policy.md | Governance, principles, roles, accountability, training and review |
| record-of-processing.md | Record of processing activities (RoPA) |
| lawful-bases.md | Article 6 bases, Article 9 conditions, legitimate interests assessments and consent |
| retention-schedule.md | Retention and deletion periods |
| processors-and-transfers.md | Processor register, contracts and international transfers |
| data-subject-rights.md | Rights handling, deadlines, identity checks and templates |
| breach-response.md | Detection, containment, notification and post-incident review |
| dpia.md | DPIA screening and assessment |
| children.md | Age gate, guardian control, visibility and reporting |
| cookies.md | Cookie and browser-storage register |
| security-measures.md | Technical and organisational measures, mapped to the repository |
| dsa.md | Digital Services Act applicability assessment |
| decision-log.md | Open decisions, owners and counsel sign-off |
| review-checklist.md | Counsel review and publication checklist |

## Status of the documents

Each document marks proposals as `proposed — counsel to confirm` or `operator to confirm`. Nothing in this pack is legal advice or a certification. Publication of a public policy requires the review checklist to be signed.
