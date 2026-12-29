# Administration and moderation

Open `/admin`. It needs a staff role and two-factor sign-in. The first time, you are taken to the security settings to set up an authenticator app or a passkey, and then straight on to the page you wanted. You see only the areas your role covers.

| Role | Works on |
|---|---|
| Super administrator | Everything, including staff roles, settings, policies and deleting accounts |
| Membership reviewer | Applications, accounts, support |
| Verification reviewer | Guardian checks, agency claims, relationships, campaigns, financial reports |
| Content moderator | Reviews, replies, abuse reports |
| Case reviewer | Disputes and appeals |
| Billing administrator | Memberships, payments, support |

`lib/permissions/check.ts` has the exact list. Give each person the smallest role that covers their work, and have at least two super administrators.

## Rules for every decision

- **Give a reason.** The member usually sees it. Write it to them: what was missing and what they can do next.
- **Leave your own cases to someone else.** The site refuses decisions about yourself, your agency or a young person you are guardian of.
- **Payment is never a factor.** Review pages do not show whether somebody pays. Do not look it up.
- **Keep private things private.** Do not name a reviewer to the reviewed side, or copy evidence anywhere.

## Daily work

**Applications.** Check identity and professional proof against the answers. Use *Ask for information* before rejecting something that can be fixed. Approval does not charge anybody; the member pays afterwards.

**Discount codes.** Under *Discount codes*, a billing administrator creates codes that make a membership free or cheaper. *A different code for each person* makes up to 50 codes at once, and each works for one person. *One code that several people share* can have a name of its own, a limit and a last day. Send the link, or just the code: after approval the member uses it on the Membership page. A completely free code asks for no card, and the membership stops by itself when the free time is over. With any other discount the member pays by card, and the full price follows. *Switch off* stops new uses; whoever already used the code keeps the discount. To end a free membership early, use *Refund and end* under *Billing*. Codes are kept in Stripe, separately for the sandbox and the live account. A free month has no payment, so it has no sale document.

**Earlier free invitations.** Links made before discount codes keep working. They are listed on the same page, where *Withdraw* and *End free access* still apply.

**Guardian checks.** For applicants under 18. Confirm that the guardian is an adult, is who they say, and may act for the young person. Nothing continues without this check. Registration for under 18s is closed until it is opened under Settings, which asks for confirmation of a legal review.

**Agency claims.** Check that the business exists and that the person may speak for it. Claiming is free. *Verified business* says only that: it is no statement about quality.

**Relationships.** A contract, booking confirmation, invoice or payment statement should show both names and the period. Without a verified relationship there is no review.

**Reviews.** Publish criticism that is specific and about professional conduct. Reject or ask for changes when a review:
- is not about the documented work
- mentions appearance, body, age, ethnicity, health or private life
- names other people or includes contact details
- claims a crime without support
- insults or threatens

The other side can reply before and after publication. A low score alone is no reason to reject.

**Disputes.** Judge the stated reason against the evidence of both sides. Decide: keep, require an amendment, or remove. Every decision names the rule it is based on. Hide the review meanwhile only when leaving it up could cause harm.

**Appeals.** Each side can appeal once. Somebody who has not decided in the same case has to take it.

**Financial reports.** Compare the amounts with the documents. The sums are already checked. Only verified reports count in the statistics.

**Abuse reports.** Look first at anything about somebody under 18. If a person may be in danger, contact the local authorities. This site is not an emergency service.

**Data requests.** Members can ask for access, correction, restriction or deletion. Deletion cannot be undone, and the page lists what has to be settled first. In the EU the usual limit for an answer is one month.

## Sale documents

**Administration, Sale documents** replaces the Take a NAP app. It follows Ordinance Н-18, Articles 52о to 52т, for card payments through Stripe.

- **Before the first sale**, the company declares the shop to НАП (Annex 33, with its electronic signature). НАП answers with a number such as RF0000001. Enter it under Settings, Prices and payment, *E-shop number from НАП*. Nothing is issued before that.
- **Each payment**, first or renewal, gets the next ten-digit number, a PDF with a QR code, and an email with the PDF. Members under 18: the email goes to the guardian.
- **Each month**, the daily job prepares last month's audit file and emails it to the team address. Upload it to НАП by the 15th. If something in that month changes, a new version arrives and replaces the earlier one.
- **Refunds** get no new number. They are in the monthly file, and the member gets a short email. Refund in Stripe or with the button under Billing; both are recorded.
- **Payments without a document** are listed on the page. Checkout takes only cards once the number is entered, but somebody who saved another method earlier can still pay with it.

Ask the accountant about: a month without a sale (НАП's format needs at least one), formal invoices for companies, VAT for customers abroad, chargebacks, and payments through the App Store or Google Play. None of these are covered here. The payment code (4, payment service provider) and Stripe's details are in `lib/sales/seller.ts`.

## Settings

A feature marked *Decision still open* stays closed until somebody records the decision. To change a price, change it in Stripe first. If the two differ, checkout pauses and nobody is charged.

## Policies

Published versions cannot be edited, because people agreed to them. Create a new version instead. Text in [square brackets] is not decided yet.
