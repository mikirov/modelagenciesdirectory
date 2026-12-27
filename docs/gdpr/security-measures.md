# Technical and organisational security measures

This document maps the measures MAD. relies on to repository evidence and records the gaps. It is not a penetration-test report and does not describe exploit steps.

## Access control

- Every page, file and operation checks permission on the server. Hiding a button is never the protection.
- One matrix in `lib/permissions/matrix.ts` decides who may do what, and tests cover every role.
- Staff roles are separate: `super_admin`, `membership_reviewer`, `verification_reviewer`, `content_moderator`, `case_reviewer`, `billing_admin`.
- Staff cannot decide a case about themselves, their agency, a person they represent, or a young member they are guardian of.
- Evidence access is limited to the owner and the staff area that needs it; every attempt is logged.

## Authentication

- Passwords are at least 12 characters and stored as scrypt hashes.
- A new password is checked against known leaks through Have I Been Pwned; only the first five characters of its SHA-1 hash are sent. If the service cannot be reached the password is accepted.
- Staff must use two-factor sign-in.
- Someone with two-factor sign-in cannot enter through Google, Apple or an email link, because those would skip the second step.
- Turning on two-factor signs out devices that had not used it; a password reset signs out all devices.
- Sessions expire after 14 days; the fresh period is 15 minutes.

## Files

- Each file is encrypted with its own AES-256-GCM key before storage; keys are wrapped with `FILE_ENCRYPTION_KEY`.
- The file type is read from the content, not the name. Images are drawn again, which removes metadata.
- A private link lasts 60 seconds, is bound to one person, and the permission is checked again when it opens.
- Evidence is never shown to the other side automatically.
- Gap: uploaded documents are not scanned for viruses. They are never opened on the server and are shown in a locked-down frame.

## Transport and cookies

- All connections use TLS.
- Cookies are HttpOnly and SameSite for authentication; the live site uses Secure and the `__Secure-` prefix.
- The theme cookie is SameSite=Lax and is not HttpOnly or Secure because the page sets it.
- A content security policy with a per-request code blocks scripts that are not MAD.'s.
- The site cannot be framed; changes are accepted only from MAD. pages.

## Logging

- The audit log records who did what, when and why. It is append-only at the database level.
- The file access log records every attempt to open a file, including refused attempts.
- The audit log holds no dates of birth, guardian details, evidence or amounts.
- With `TEAM_EMAIL` set, a server fault emails the team the route pattern and kind of the fault, never the error text or the address, so no personal data. The app's own error lines use the route pattern too.
- Vercel's request logs still record full addresses, which can hold a profile name or an invitation code, and an unexpected error's message can appear in the logs. How long Vercel keeps them is for the operator to confirm.

## Rate limiting

- Sign-in, registration, password resets and codes are limited per address, in the database, so limits hold across servers.
- The public withdrawal operation works without an account and is limited per address.
- Expired counters are deleted daily.

## Secrets

- Database, payment, mail, storage and encryption secrets are environment values, never in the repository.
- Server-only modules fail the build if they would reach the browser.
- A leaked key is replaced at its source and redeployed; replacing `FILE_ENCRYPTION_KEY` without a migration would make existing files unreadable.
- The encryption key must be stored outside the hosting dashboard and backed up.

## Backups

- `/api/cron/backup` makes a nightly database backup, encrypted with AES-256-GCM, and deletes those older than 30 days. It runs only once `BACKUP_ENCRYPTION_KEY` is set.
- Uploaded files are not part of it; the file bucket has no versions or backups.
- Gap: backups must be turned on, and one restore test recorded, before launch.
- A restored backup must be re-checked against the retention schedule before use.

## Monitoring

- `/api/health` is the health endpoint.
- The daily job reports counts and a failure count.
- Gap: an uptime monitor is not connected; the launch checklist requires one.
- Gap: no automated evidence-retention job exists yet. The periods marked `manual` in `retention-schedule.md` depend on a person.

## Organisational measures

- Induction and annual training on this pack, the permission matrix, evidence handling, children's safeguards, phishing and incident reporting.
- Access review when a staff role changes or ends.
- Processor review before a new provider is used.
- Breach response in `breach-response.md`.
- Annual review of this pack.

## Known limits

- The content security policy allows inline styles because React needs them.
- Uploaded documents are not virus-scanned.
- Backups, monitoring and automated evidence retention are not fully switched on.
- A screen-reader test by a person is still needed for accessibility, which is outside data protection but part of launch readiness.
