# Retention schedule

This schedule sets a proposed period for every category of personal data. Periods marked `code` are enforced by the software. Periods marked `manual` are the ones stated in the public privacy notice since 2026-12-27; nothing enforces them automatically, so a person has to review and delete. The lawyer's review of all periods is still open in `decision-log.md`.

| Data | Source table or system | Trigger | Proposed period | Status | Owner |
| Sign-in sessions | `sessions` | Last use or sign-out | 14 days after last use | code | super_admin |
| Email-confirmation and password-reset links | `verifications` | Expiry | 1 hour | code | super_admin |
| Guardian invitations | `guardian_relationships.invite_expires_at` | Expiry | 7 days | code | verification_reviewer |
| Sign-in and API rate counters | `rate_limits`, `auth_rate_limits` | Last request | 1 day | code | super_admin |
| Account and profile | `users`, `model_profiles`, `photographer_profiles`, `brand_client_profiles`, `agency_profiles` | Deletion request | Until deletion, then neutralised | code on erasure | super_admin |
| Identity, business and professional-proof documents | `files`, `verification_documents` | Application decision or account closure | 12 months after decision or closure | manual | verification_reviewer |
| Rejected or withdrawn applications | `applications`, `application_events` | Decision or withdrawal | 12 months after decision | manual | membership_reviewer |
| Relationship evidence | `professional_relationships`, `files` | Review decision or relationship end | 12 months after review decision or relationship end | manual | verification_reviewer |
| Review and dispute evidence | `review_evidence`, `files` | Case closed | 12 months after the case closes | manual | case_reviewer |
| Published reviews, replies and moderation history | `agency_reviews`, `model_reviews`, `review_responses`, `moderation_events` | Listing removed or account erased | While the listing exists; after erasure, without the writer's name | code on erasure | content_moderator |
| Financial reports, invoices and accounting records | `financial_reports`, `financial_report_versions`, `financial_transactions`, `files`, Stripe records | Report submitted or payment made | 10 years under Bulgarian accounting law | manual | billing_admin |
| Sale documents and monthly files for НАП | `sales`, `sale_documents`, `sale_refunds`, `sale_exceptions`, `audit_files`, encrypted PDF and XML files in the bucket | Payment made | 10 years under Bulgarian accounting law; kept after erasure with the buyer's name | manual | billing_admin |
| Withdrawal requests | `withdrawal_requests` | Request received | 10 years | manual | billing_admin |
| Membership and subscription records | `memberships`, `subscription_records`, `stripe_customers` | Subscription ends | While the membership exists; payment records per accounting period | manual | billing_admin |
| In-app purchases | `store_purchases`, `store_accounts` | Subscription ends | 10 years; kept after erasure without the person's name | manual | billing_admin |
| Block lists | `blocks` | Unblocked, or either person's account erased | Until then | code | super_admin |
| Phone notification tokens | `push_devices` | Sign-out, removal by the app or erasure | Until then; the daily job deletes expired sessions and their tokens | code | super_admin |
| Audit log | `audit_logs` | Entry created | As long as needed to prove decisions; no fixed period, because the database refuses to delete entries | none | super_admin |
| File access log | `file_access_log` | Entry created | 24 months | manual | super_admin |
| Support cases and messages | `support_cases`, `support_messages`, support inbox | Case closed | 24 months | manual | membership_reviewer |
| Notifications | `notifications` | Created | 12 months | manual | super_admin |
| Data subject requests | `data_requests` | Request closed | 24 months | manual | super_admin |
| Consent records and guardian consents | `consent_records`, `guardian_consents` | Record created | While the account exists; after erasure, the proof of consent stays without contact details | manual | super_admin |
| Agency listings and claims | `agency_profiles`, `agency_claims` | Listing removed or claim decided | While published; claim records 24 months after decision | manual | verification_reviewer |
| Saved and viewed agencies | `saved_agencies`, `agency_views` | Deletion or inactivity | Until deletion; views aggregated or deleted with the account | manual | super_admin |
| Aggregate page views and speed | Vercel analytics | Collected | Per Vercel configuration, no longer than needed for reporting | operator to confirm | super_admin |
| Backups | Encrypted nightly database backups, `lib/backup` | Next successful nightly backup after 30 days | 30 days; erased data can remain in them until then | code, once `BACKUP_ENCRYPTION_KEY` is set | super_admin |
| Erased accounts | `users` and linked tables | Deletion completed | Name, contact details and private data replaced or removed; records that must stay are kept without the person's name | code on erasure | super_admin |

## How erasure works

`lib/domain/erasure.ts` removes sessions, passwords, two-factor records, private profiles, application answers, campaigns, guardian contact details, saved and viewed agencies, block lists, phone notification tokens, notifications, support conversations, unfinished financial reports and files, unless a file is evidence in an open case. It replaces the name, email address and public model fields, and keeps reviews, submitted financial reports, consent proof, the audit log and invoices without the person's name.

## How retention is enforced

- The daily job deletes expired sessions, rate counters and verification records, expires guardian invitations and releases guardians when a member turns 18.
- Nothing deletes the `manual` rows, and the `retention.evidence_days` setting is not read by any code. There is also no staff button to delete one document, application, support case or log entry: the erasure workflow covers a whole account only. Until a job exists, someone with database and file-storage access has to do the review, at least once a year.
- The database refuses to change or delete entries in `audit_logs`, `guardian_consents` and `financial_report_versions`.
- The nightly backup deletes backups older than 30 days. If the backup does not run, old backups stay, so a failed run needs attention. Uploaded files are not in the backups.
- Erasures made after a backup was taken have to be repeated if that backup is restored. Nothing does this automatically. A restored backup must be re-checked against this schedule before it is used.
- Deletion at Stripe is a separate operator action; the Stripe customer is not deleted by the application.
