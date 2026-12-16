# Processors and international transfers

Every contract status, sub-processor list and transfer mechanism below is `operator to confirm` until the super administrator has seen the signed terms and recorded them in `decision-log.md`. Repository documents show the intended setup, not proof of the live contract.

| Provider | Service | Data shared | Role | DPA status | Sub-processors | Transfer mechanism | TIA | Evidence | Owner |
| Vercel | Hosting, page delivery, aggregate page-view and speed measurement | Account and profile pages, application and review content, logs, aggregate usage data | Processor | Operator to confirm | Operator to confirm | EU region; US/global network for delivery and analytics — adequacy or SCCs to confirm | Operator to confirm | `docs/DEPLOY.md`, `app/layout.tsx`, `next.config.ts` | super_admin |
| Railway | Postgres database and S3-compatible encrypted file bucket | All database records and encrypted files | Processor | Operator to confirm | Operator to confirm | Amsterdam, Netherlands — EEA | Not required if EEA only; operator to confirm | `docs/DEPLOY.md`, `lib/files/storage.ts` | super_admin |
| Stripe | Hosted checkout, subscriptions, invoices and billing portal | Name, email, customer and subscription identifiers, payment status, invoices | Processor; independent controller for its own payment processing | Operator to confirm | Operator to confirm | EU and other countries under Stripe terms; SCCs to confirm | Operator to confirm | `lib/stripe.ts`, `lib/domain/billing.ts`, `docs/DEPLOY.md` | billing_admin |
| Zoho | SMTP email delivery | Name, email address, message content | Processor | Operator to confirm | Operator to confirm | EU and other countries; SCCs to confirm | Operator to confirm | `docs/PLAN.md`, `lib/mail/index.ts`, environment configuration | super_admin |
| Google | Optional sign-in | Name, email address, provider identifier | Independent controller for sign-in; processor only if a separate contract applies | Operator to confirm | Operator to confirm | Worldwide; adequacy or SCCs where required | Operator to confirm | `lib/auth/social.ts`, `lib/auth/server.ts`, `docs/SIGN-IN.md` | super_admin |
| Apple | Optional sign-in | Name, email address (including private relay), provider identifier | Independent controller for sign-in; processor only if a separate contract applies | Operator to confirm | Operator to confirm | Worldwide; adequacy or SCCs where required | Operator to confirm | `lib/auth/social.ts`, `lib/auth/server.ts`, `docs/SIGN-IN.md` | super_admin |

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
