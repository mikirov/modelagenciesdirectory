# Children and guardian safeguards

## Age gate

Registration for under-18s is closed. It opens only after a legal review, a completed DPIA and a tested guardian process. The minimum age is set before registration opens. A person who registered as an adult but is found to be under 18 is paused until a guardian agrees, or the account is closed.

## Guardian verification

- The young person names a parent or legal guardian.
- The guardian is invited by email; the invitation expires after 7 days.
- The guardian gives consent and the verification reviewer checks identity and authority.
- The guardian has their own account and is the main contact.
- The guardian can withdraw; the account pauses, the profile is hidden and nothing waits for approval.

## Consent matrix

`REQUIRED_CONSENTS` in `lib/domain/constants.ts` contains `account` and `data_processing`. Both are required for the account to exist.

| Consent | Required | What it covers |
| account | Yes | The account and the guardian relationship |
| data_processing | Yes | Processing described in the privacy notice |
| profile_visibility | No | Whether other members can see the profile |
| financial_reports | No | Whether the guardian approves financial reports before submission |
| reviews | No | Whether the guardian approves reviews and relationships before submission |

Each choice is recorded in `guardian_consents` with the time. Withdrawal takes effect for future processing.

## Visibility defaults

A young member's profile is hidden until the guardian allows it. The site does not show age, date of birth, city, school, address, contact details, guardian or travel plans. Visible profiles do not say that the person is under 18.

## No contact

There is no private messaging, no comments and no way to send a job offer through MAD. Adults cannot contact a young member through the site. A report about contact outside MAD. is handled as a safety matter.

## Retention

Application and guardian data stay while the account exists. Invitation tokens expire after 7 days. After age-out, guardian control ends and the guardian no longer sees new activity. Evidence retention follows `retention-schedule.md`.

## Age-out

At 18, control passes to the member. The guardian relationship ends and the former guardian does not see new activity. Consents that were required for the account remain recorded as proof of the basis on which the account was opened.

## Reporting

Reports about a young person are looked at first. Emergency services first where there is immediate danger. The European emergency number is 112; the child helpline is 116 111; the missing children line is 116 000. Do not send abuse images to MAD.; give them to the police.

## Open decision

Whether and when under-18 registration opens is recorded in `decision-log.md`. Until then, the public child-safety policy states that registration is closed.
