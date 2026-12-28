# Security

How the site protects accounts, files and decisions. To report a problem, write to the address in `SUPPORT_EMAIL`.

## Access

- Every page, file and operation checks permission on the server. Hiding a button is never the protection.
- One matrix in `lib/permissions/matrix.ts` decides who may do what. `tests/unit/permissions.test.ts` covers every role.
- A membership opens only after a person approved the application **and** Stripe confirmed the payment through a signed message. Returning from the payment page opens nothing.
- Administration needs a staff role and two-factor sign-in. Each staff role covers only its own areas.
- Staff cannot decide on their own applications, reviews, reports or agencies.
- Only three operations work without signing in: reading the directory, one agency, and the online withdrawal (`POST /withdrawals`, which the law requires to work without account access). It allows 5 per hour from one network address and refuses names that carry a link. It sends at most 3 confirmation emails a day to one address and 200 a day in total; past either limit the withdrawal is still recorded and billing staff send the email from Admin > Billing, so nobody can block someone else's withdrawal. It answers only with a receipt, never with account details. `tests/unit/openapi.test.ts` fails if another public operation appears.

- `GET /directory` also works without signing in. It returns the same summaries as the public directory pages: adults who chose to be visible, with name, country and picture, plus the city of an agency.

## Mobile app

- The app uses the same API and the same sessions as the website. Every action is described at `/api/v1/openapi.json`.
- It signs in at `/api/auth/sign-in/email` with the header `x-mad-client: ios` or `android`, and keeps the `set-auth-token` answer in the Keychain or Keystore. It sends it as `Authorization: Bearer …` and does not send cookies.
- The second step and passkeys use a short-lived cookie. For those requests the app sends the cookie back with `Origin` set to the site address.
- The token is a signed reference to a session in the database, not a JWT, so suspending someone, resetting a password or signing out a device ends it at once.
- Browsers never receive the token. Changes made with a cookie still have to come from our own pages.

## Accounts

- Passwords have at least 12 characters and are stored as scrypt hashes.
- Sign-in, registration, password resets and codes are limited per address, in the database, so the limits hold on every server.
- On staging and previews, emailed links carry the Vercel share token so testers get past deployment protection. The live site never adds it.
- Someone with two-factor sign-in cannot enter through Google, Apple or an email link, because those would skip the second step.
- Turning on two-factor sign-in signs out every device that had not used it. A password reset signs out all devices.

## Files

- Each file is encrypted with its own key (AES-256-GCM) before it leaves the server. Those keys are encrypted with `FILE_ENCRYPTION_KEY`. The storage provider only ever holds unreadable data.
- The type is read from the content, not from the file name. Images are drawn again, which removes location data and anything hidden in them.
- A link to a private file works for 60 seconds, for one person, and the permission is checked again when it opens.
- Evidence is seen by its owner and the staff who need it for a decision. It is never shown to the other side.

## What reaches the browser

- Every API answer passes through a declared type in `lib/api/dto.ts`. A field that is not listed there is removed, and an answer of the wrong shape is withheld.
- Public pictures are kept by the delivery network and browsers for up to 5 minutes each, so a hidden profile’s picture can stay reachable for about 10 minutes. Pictures of members under 18 are never kept by the network.
- Code that reads keys or the database is marked `server-only`, so a build that tried to send it to the browser would fail.
- `tests/e2e/exposure.spec.ts` plants fake secrets and private details, then searches every file, page and answer that a visitor, a member and a staff member can load.
- The site sets four cookies and stores nothing else in the browser. `tests/e2e/policies.spec.ts` compares them with the cookie policy.

## Database connection

The connection to a database on another machine is always encrypted (`lib/db/ssl.ts`). Railway signs its own certificate, so the certificate’s owner is not checked. Adding `?sslmode=verify-full` to `DATABASE_URL` turns that check on once a trusted certificate is available.

## Records

- Decisions, submitted report versions and the audit log cannot be changed or deleted. The database itself refuses.
- The log holds who did what and why. It holds no dates of birth, guardian details, evidence or amounts.

## Independence

Code that moderates reviews, calculates scores or orders results never reads membership data. A test checks this.

## Browser

A content security policy with a new code per request blocks scripts that are not ours. The site cannot be framed. Changes are accepted only from our own pages. Authentication cookies are `HttpOnly` and `SameSite`, and `Secure` on the live site. The theme cookie is `SameSite=Lax` and is not `HttpOnly` or `Secure` because the page sets it.

## If something goes wrong

1. **A key leaked.** Replace it where it comes from, update Vercel, deploy again. Changing `BETTER_AUTH_SECRET` signs everyone out and makes saved two-factor secrets unreadable, so staff have to set it up again. Never simply replace `FILE_ENCRYPTION_KEY`: existing files would become unreadable.
2. **An account was taken over.** Suspend the person in **Admin > People**. That ends every session at once.
3. **Personal data may have been seen.** Follow `docs/gdpr/breach-response.md`. Keep the logs and the time of discovery; the supervisory authority decision is due within 72 hours.

## Known limits

- `docs/gdpr/security-measures.md` maps these measures to the repository and lists the remaining gaps.
- Uploaded documents are not scanned for viruses. They are never opened on the server, and browsers show them in a locked-down frame.
- The content policy allows inline styles, because React needs them.
- Error tracking is not connected. Errors are in the Vercel logs.

## Sign-up and passwords

- A new or changed password is checked against known leaks with Have I Been Pwned. Only the first five characters of its SHA-1 fingerprint are sent. If the service does not answer, the password is accepted (`lib/auth/breached.ts`).
- Sign-up has a hidden field that people never see; a request that fills it in is refused. Together with the sign-up rate limit this stops simple bots only. It is not a CAPTCHA.
- Someone who mistyped their address at sign-up can enter another one on the page that asks them to confirm it. The first account is deleted, and its link stops working, only if the request carries that account's password, the address was never confirmed, the sign-up is less than 24 hours old and nothing else is recorded on it (`lib/auth/mistyped.ts`). The answer is the same either way. After confirmation the address cannot be changed this way.
- Administration asks for the second sign-in step again 12 hours after the last time, on the same session.

## Error alerts

With `TEAM_EMAIL` set, a server fault emails the team: at most one an hour for each kind and ten a day. The message holds the route and the kind of error, never the error text.

## Backups

`/api/cron/backup` runs nightly once `BACKUP_ENCRYPTION_KEY` is set. It reads every table at one moment, compresses it, encrypts it with AES-256-GCM and keeps 30 days. Use `BACKUP_S3_*` for a bucket apart from the file bucket. The key must also be kept outside Vercel: without it no backup can be read.

Restore into a database that has had the migrations run, as a user who may set `session_replication_role`:

    bun run scripts/restore-backup.ts
    bun run scripts/restore-backup.ts <key> --into <database url>

Uploaded files are not part of this backup.

## Blocking

A block hides each side's profiles from the other in the signed-in directory and search, and stops either adding work with the other. Published reviews, scores and replies stay. The blocked account is not told. A member under 18 can block; only their guardian can unblock. Public pages for signed-out visitors do not change.

## Push notifications

A phone's token is tied to the session that registered it, so signing out, suspension or erasure removes it. Nothing sends pushes yet.

## In-app purchases

- Apple and Google stay closed until their settings are present. Test purchases count only when explicitly allowed.
- The app attaches a random id from `/billing/store/prepare` to the purchase. That id, never a caller's claim, decides whose membership changes.
- Nothing in a store notification is believed. It only names a subscription, which is read again from the store. The Google address also requires a secret token.
