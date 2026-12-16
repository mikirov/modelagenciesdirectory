# Retention schedule

This schedule sets a proposed period for every category of personal data. Periods marked `code` follow behaviour already implemented. Other periods are `proposed — counsel to confirm` or `operator to confirm` and must not be described as final in public text.

| Data | Source table or system | Trigger | Proposed period | Status | Owner |
| Sign-in sessions | `sessions` | Last use or sign-out | 14 days after last use | code | super_admin |
| Email-confirmation and password-reset links | `verifications` | Expiry | 1 hour | code | super_admin |
| Guardian invitations | `guardian_relationships.invite_expires_at` | Expiry | 7 days | code | verification_reviewer |
| Sign-in and API rate counters | `rate_limits`, `auth_rate_limits` | Last request | 1 day | code | super_admin |
| Account and profile | `users`, `model_profiles`, `photographer_profiles`, `brand_client_profiles`, `agency_profiles` | Deletion request | Until deletion, then neutralised | code plus proposal | super_admin |
| Identity, business and professional-proof documents | `files`, `verification_documents` | Application decision or account closure | 12 months after decision or closure | proposed — counsel to confirm | verification_reviewer |
| Rejected or withdrawn applications | `applications`, `application_events` | Decision or withdrawal | 12 months after decision | proposed — counsel to confirm | membership_reviewer |
| Relationship evidence | `professional_relationships`, `files` | Review decision or relationship end | 12 months after review decision or relationship end | proposed — counsel to confirm | verification_reviewer |
| Review and dispute evidence | `review_evidence`, `files` | Case closed | 12 months after the case closes | proposed — counsel to confirm | case_reviewer |
| Published reviews, replies and moderation history | `agency_reviews`, `model_reviews`, `review_responses`, `moderation_events` | Listing removed or account erased | While the listing exists; after erasure, without the writer's name | code plus proposal | content_moderator |
| Financial reports, invoices and accounting records | `financial_reports`, `financial_report_versions`, `financial_transactions`, `files`, Stripe records | Report submitted or payment made | 10 years under Bulgarian accounting law | proposed — counsel to confirm | billing_admin |
| Withdrawal requests | `withdrawal_requests` | Request received | 10 years | proposed — counsel to confirm | billing_admin |
| Membership and subscription records | `memberships`, `subscription_records`, `stripe_customers` | Subscription ends | While the membership exists; payment records per accounting period | proposed — counsel to confirm | billing_admin |
| Audit log | `audit_logs` | Entry created | 24 months | proposed — counsel to confirm | super_admin |
| File access log | `file_access_log` | Entry created | 24 months | proposed — counsel to confirm | super_admin |
| Support cases and messages | `support_cases`, `support_messages`, support inbox | Case closed | 24 months | proposed — counsel to confirm | membership_reviewer |
| Notifications | `notifications` | Created | 12 months | proposed — counsel to confirm | super_admin |
| Data subject requests | `data_requests` | Request closed | 24 months | proposed — counsel to confirm | super_admin |
| Consent records and guardian consents | `consent_records`, `guardian_consents` | Record created | While the account exists; after erasure, the proof of consent stays without contact details | proposed — counsel to confirm | super_admin |
| Agency listings and claims | `agency_profiles`, `agency_claims` | Listing removed or claim decided | While published; claim records 24 months after decision | proposed — counsel to confirm | verification_reviewer |
| Saved and viewed agencies | `saved_agencies`, `agency_views` | Deletion or inactivity | Until deletion; views aggregated or deleted with the account | proposed — counsel to confirm | super_admin |
| Aggregate page views and speed | Vercel analytics | Collected | Per Vercel configuration, no longer than needed for reporting | operator to confirm | super_admin |
| Backups | Railway database and bucket backups | Backup cycle | 30 days | operator to confirm | super_admin |
| Erased accounts | `users` and linked tables | Deletion completed | Name, contact details and private data replaced or removed; records that must stay are kept without the person's name | code plus proposal | super_admin |

## How erasure works

`lib/domain/erasure.ts` removes sessions, passwords, two-factor records, private profiles, application answers, campaigns, guardian contact details, saved and viewed agencies, notifications, support conversations, unfinished financial reports and files, unless a file is evidence in an open case. It replaces the name, email address and public model fields, and keeps reviews, submitted financial reports, consent proof, the audit log and invoices without the person's name.

## How retention is enforced

- The daily job deletes expired rate counters and verification records, expires guardian invitations and releases guardians when a member turns 18.
- Evidence deletion is not automated yet. The setting records the decision until counsel confirms the periods; until then, staff delete files through the erasure workflow.
- Backups age out on the backup cycle. A restored backup must be re-checked against this schedule before it is used.
- Deletion at Stripe is a separate operator action; the Stripe customer is not deleted by the application.
