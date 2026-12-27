# Processors and international transfers

Every contract status, sub-processor list and transfer mechanism below is `operator to confirm` until the super administrator has seen the signed terms and recorded them in `decision-log.md`. Repository documents show the intended setup, not proof of the live contract.

| Provider | Service | Data shared | Role | DPA status | Sub-processors | Transfer mechanism | TIA | Evidence | Owner |
| Vercel | Hosting, page delivery, aggregate page-view and speed measurement | Account and profile pages, application and review content, logs, aggregate usage data | Processor | Operator to confirm | Operator to confirm | EU region; US/global network for delivery and analytics — adequacy or SCCs to confirm | Operator to confirm | `docs/DEPLOY.md`, `app/layout.tsx`, `next.config.ts` | super_admin |
| Railway | Postgres database, S3-compatible encrypted file bucket, and encrypted nightly backups unless `BACKUP_S3_*` names another bucket | All database records, encrypted files and encrypted backups | Processor | Operator to confirm | Operator to confirm | Amsterdam, Netherlands — EEA | Not required if EEA only; operator to confirm | `docs/DEPLOY.md`, `lib/files/storage.ts`, `lib/backup/store.ts` | super_admin |
| Stripe | Hosted checkout, subscriptions, invoices and billing portal | Name, email, customer and subscription identifiers, payment status, invoices | Processor; independent controller for its own payment processing | Operator to confirm | Operator to confirm | EU and other countries under Stripe terms; SCCs to confirm | Operator to confirm | `lib/stripe.ts`, `lib/domain/billing.ts`, `docs/DEPLOY.md` | billing_admin |
| Zoho | SMTP email delivery, including fault alerts to the team | Name, email address, message content; for alerts the route pattern and kind of the fault | Processor | Operator to confirm | Operator to confirm | EU and other countries; SCCs to confirm | Operator to confirm | `docs/PLAN.md`, `lib/mail/index.ts`, environment configuration | super_admin |
| Google | Optional sign-in | Name, email address, provider identifier | Independent controller for sign-in; processor only if a separate contract applies | Operator to confirm | Operator to confirm | Worldwide; adequacy or SCCs where required | Operator to confirm | `lib/auth/social.ts`, `lib/auth/server.ts`, `docs/SIGN-IN.md` | super_admin |
| Apple | Optional sign-in | Name, email address (including private relay), provider identifier | Independent controller for sign-in; processor only if a separate contract applies | Operator to confirm | Operator to confirm | Worldwide; adequacy or SCCs where required | Operator to confirm | `lib/auth/social.ts`, `lib/auth/server.ts`, `docs/SIGN-IN.md` | super_admin |
| Apple App Store | Sale of in-app memberships | Random account token attached to the purchase, transaction id | Independent controller for the sale | Operator to confirm | Operator to confirm | Worldwide; adequacy or SCCs where required | Operator to confirm | `lib/stores/apple.ts`, `lib/domain/store-billing.ts` | billing_admin |
| Google Play | Sale of in-app memberships | Random account token attached to the purchase, purchase token | Independent controller for the sale | Operator to confirm | Operator to confirm | Worldwide; adequacy or SCCs where required | Operator to confirm | `lib/stores/google.ts`, `lib/domain/store-billing.ts` | billing_admin |
| Have I Been Pwned | Leaked-password check | First five characters of a password's SHA-1 hash, sent from the server | Recipient of data that does not identify the member; counsel to confirm | Operator to confirm | Operator to confirm | Outside the EEA possible; counsel to confirm that no mechanism is needed | Operator to confirm | `lib/auth/breached.ts` | super_admin |

A backup bucket at another provider has to be added here, and to the public notice, before it is used.

## Additional recipients

- Authorities and courts, where the law requires disclosure.
- Emergency services or child protection, where there is a risk to life or safety.
- Professional advisers under a duty of confidence.

## Transfer decision

For every provider outside the EEA:

1. Confirm whether an adequacy decision covers the transfer.
2. If not, confirm that the European Commission's standard contractual clauses are in the signed contract.
3. Record a transfer impact assessment covering the data, the legal system of the destination, the safeguards and any supplementary measures.
4. Record the mechanism and assessment in this register before relying on it.

## Sub-processor changes

A provider must give notice of a sub-processor change where the contract requires it. The super administrator reviews the change, updates this register and decides whether the public notice needs an update.

## Review

Review this register annually, after a contract change, and after a breach. Record the review in git.
