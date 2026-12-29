import type { PolicySlug } from "@/lib/domain/constants";
import type { Settings } from "@/lib/domain/settings";
import { entity, entityAddress } from "@/lib/entity";
import { withdrawalForm } from "./withdrawal-form";

/**
 * Working drafts that describe how the software behaves today. A lawyer has to
 * review them before launch. Open decisions are in docs/gdpr/decision-log.md;
 * square brackets are reserved for internal links such as [words](/path).
 * Versions published in the admin area replace these.
 *
 * Format: "## " starts a section, "- " a list item, "| " a table row (the first
 * row is its heading). Blocks are separated by a blank line.
 *
 * When the software changes, change the text. tests/unit/policies.test.ts and
 * tests/e2e/policies.spec.ts compare some of it with what the site really does.
 */
const drafts: Record<PolicySlug, string> = {
  terms: `
These terms are the agreement between you and MAD. about using this site. They apply together with the review policy, the professional conduct guidelines, the subscription terms and the child and guardian safety policy. The privacy notice and the cookie policy explain how we use data. They are information, not part of the agreement.

## Who we are

MAD. Model Agencies Directory (“MAD.”, “we”) is operated by ${entity.legalName} (“${entity.registeredName}”), company number (UIC) ${entity.uic}, registered at ${entityAddress}. MAD. was founded by VÈLISHE Model Management, a modelling agency. VÈLISHE and its partners are listed, reviewed and moderated by the same rules as everyone else, and their profiles carry a visible notice.

You can reach us at {contact} or by phone at ${entity.phone}. This is also the contact point for authorities and for anyone who wants to report illegal content. You can write in English or Bulgarian. ${entity.vatNumber ? `Our VAT number is ${entity.vatNumber}. ` : ""}The company is entered in the Commercial Register of the Registry Agency of Bulgaria. Consumer protection in Bulgaria is supervised by the Commission for Consumer Protection, and data protection by the Commission for Personal Data Protection.

These terms, the subscription terms and the privacy notice are also available in [Bulgarian](/legal/terms/bg). Both language versions have the same content.

## What MAD. is, and what it is not

MAD. is a directory of modelling agencies with reviews by people who documented that they worked together. Members can also keep private records of bookings and payments.

MAD. is not an agency, an employer, a casting service or a marketplace. We do not arrange work, negotiate contracts, hold money for members or take a share of anyone’s earnings. There is no private messaging between members.

## Opening an account

- You need a confirmed email address, and you have to give your own legal name. Other members never see it.
- One person, one account and one approved account type at a time.
- Keep your password to yourself. Tell us at once if someone else may have used your account.
- You act for a company only if you are allowed to. We may ask for proof.
- You have to be 18 or older. Younger models can join only with a parent or legal guardian, under the child and guardian safety policy, and only while registration for them is open.

## Approval

Member features open after a person at MAD. has approved your application. We check who you are and whether you work in the role you apply for. We may ask for more information, and we may refuse. You get the reason in writing and can apply again when something has changed.

Approval says that we checked an application. It is not a recommendation, a licence or a certificate.

## Listings of agencies

We list agencies so that models can find and compare them. A listing can exist without the agency having asked for it, and is marked “Not claimed” until someone who may act for the agency claims it. Claiming is free.

An agency can correct its listing or ask for a correction at any time. “Verified business” means that we checked that the business exists and that its representative may act for it. It says nothing about quality, solvency, safety or conduct.

## What you publish

You keep the rights in what you write and upload. You allow us to store it, check it, show it in the directory and in shared previews of a page, and keep it as part of the record for as long as these terms and the privacy notice say. The permission is worldwide, free of charge and not exclusive, and covers nothing else. We do not sell your content or use it in advertising.

You are responsible for what you publish. It has to be true to the best of your knowledge, your own experience, and follow the review policy and the conduct guidelines. Do not upload anything that you are not allowed to share.

## What is not allowed

- False accounts, invented relationships, or documents that were changed to mislead
- Reviews written for money, discounts, work or revenge, and any attempt to buy or force a review
- Threats, harassment, discrimination, or anything sexual about a person under 18
- Publishing contact details, documents or private facts about others
- Collecting data from the site in bulk, or using it to contact, screen or profile people
- Testing or getting around the security of the site without our written permission
- Using MAD. in any way that breaks the law

## How we moderate

People make every decision about reviews, replies, reports and accounts. Software helps them: it refuses text that contains contact details or comments on a model’s appearance automatically, before a person sees it, and marks other wording that a moderator should look at, such as accusations of a crime. Software never publishes, rejects or removes anything on its own judgement of the content.

If we reject, hide or remove something, or limit an account, we tell the person concerned what we decided, which rule it rests on and how to object. Reviews can be disputed, and each side can appeal once. Somebody else decides the appeal. For anything else, write to us from Help. You can also use any out-of-court body or court that is open to you by law.

## Reporting content

Members can report a listing, profile or review on its own page. Anyone else can write to {contact}. Tell us where the content is, why you think it is illegal or breaks our rules, and how to reach you. If you use the email route, you do not have to give your name when it is about the sexual abuse of a child. We confirm that we have received a report, decide without undue delay and tell you the outcome.

If someone is in danger, call the emergency services first.

## Order of search results

Agencies are listed by name, unless you choose another order: place, reputation or last update. Reputation means the average of published reviews. Agencies without enough reviews come last in that order. Payment, membership and advertising have no effect on the order. There are no paid positions.

## Membership and payment

Some features need a paid membership. Prices are shown in euros and include VAT where it applies, so the price you see is the total you pay. Renewal, cancellation and the right of withdrawal are explained in the subscription terms. Replying to a review, opening a dispute, appealing and claiming a listing are always free.

## When a paid membership ends

A cancelled membership runs to the end of the month you have paid for. After that, member-only features stop, and your account keeps basic access: you can still sign in, manage your data, download a copy, contact support and reply to reviews, open disputes and appeals about you, and use the public pages. Your published reviews, replies and case history stay as described in the privacy notice. Your approved application stays on record, so you can subscribe again without applying anew.

## Limiting or closing an account

You can close your account at any time, under Settings, Privacy. A running membership has to end first, and open disputes have to be decided.

We may limit or suspend an account that breaks these terms. We choose the mildest step that works, and consider how serious the breach is and whether it happened before. We give notice first unless waiting could cause harm or the law does not allow it. If we close your account without a breach on your side, we refund the paid time that you have not used, in proportion to the days left. Otherwise memberships are non-refundable, except where the law requires a refund.

## What we are responsible for

We check applications, relationships and reviews with care. We cannot promise that every statement by a member is correct or complete, and we do not guarantee the quality, solvency, safety or conduct of anyone listed. Decide for yourself before you sign, travel or pay, and take advice where a contract matters.

We try to keep the site available, but it can be interrupted for maintenance or by faults outside our control.

Nothing in these terms limits liability that cannot be limited by law, such as for intent, gross negligence, or injury to life, body or health, and nothing takes away your rights as a consumer. Any further limit on our responsibility is set only where the law allows it.

## Changes to these terms

We may change these terms when the service, the law or a security need changes. We tell members at least 30 days before a change that affects them, and you can close your account before it starts. Earlier versions stay on record, with the version that you accepted and when.

## Law and disputes

These terms are governed by Bulgarian law. The courts of the place where the controller is registered have jurisdiction, unless the law requires another court. If you are a consumer, you keep the protection of the mandatory rules of the country where you live, and you can bring a case there. For a data protection question, you can also complain to the Commission for Personal Data Protection (CPDP). Please write to {contact} first. Most problems can be solved faster that way.

If you are a consumer, you can also complain to the Commission for Consumer Protection (Комисия за защита на потребителите, KZP), 4A Slaveykov Square, 1000 Sofia, www.kzp.bg, phone 0700 111 22. Its General Conciliation Commission settles consumer disputes out of court and free of charge (alternative dispute resolution). You can ask it at adr.kzp.bg, and we will take part. If you live in another EU country, the European Consumer Centre in your country can help you.
`,

  privacy: `
This notice explains which personal data MAD. uses, why, who can see it and what you can decide. It covers visitors, members, guardians, and people who are mentioned in reviews or documents.

## The short version

- We ask for what we need to check that people and their working relationships are real, and no more.
- Evidence, contracts, invoices, dates of birth and contact details are never shown to other members.
- Published reviews show the writer’s account type, not their name.
- There is no advertising, no tracking across sites and no sale of data.
- You can download your data, correct it or ask for deletion in your account.
- If your profile is visible to members, your professional name, photo and country are also shown in the public directory. You can hide them there at any time in My profile. Members under 18 are never shown publicly.

## Who is responsible

${entity.legalName} (“${entity.registeredName}”), company number (UIC) ${entity.uic}, registered at ${entityAddress}, is responsible for your data. We have not appointed a statutory data protection officer. Write to {contact} with any question about privacy, and we will route it to the person responsible.

## What we collect, and why

| Data | What we use it for | Legal basis |
| Name, email address, password (stored only as a hash), time zone | Running your account and telling you about it | Contract |
| Application answers and proof: date of birth, work history, links, identity, business and professional documents | Deciding on your application and preventing false accounts | Contract; legitimate interests in a trustworthy directory |
| Guardian’s name, email address, relationship, identity and consents | Protecting members under 18 | Legal obligation; consent of the guardian; legitimate interests in protecting children |
| Relationships, and documents that prove them | Deciding who may review whom | Legitimate interests in genuine reviews; contract |
| Reviews, scores, replies, disputes and appeals | Publishing and moderating the directory | Contract; legitimate interests in reliable public information |
| Bookings, invoices, payments and deductions that you enter | Your private records, and their verification if you submit them | Contract |
| Verified reports, without names, in groups | Industry statistics in which nobody can be recognised | Legitimate interests in transparency in the industry |
| Membership, payment status and Stripe customer number | Giving access to paid features, accounting | Contract; legal obligation for accounting records |
| If you buy a membership in our phone app: the store, the product, Apple’s or Google’s purchase number, the status and end date, and a random number that links the purchase to your account | Giving access to paid features, accounting | Contract; legal obligation for accounting records |
| The first five characters of the SHA-1 hash of a new password | Checking whether the password is in a known data leak. We do not store this hash | Legitimate interests in secure accounts |
| Accounts that you block, and when | Hiding your profiles from each other for signed-in members, and stopping either of you from adding work with the other | Contract; legitimate interests in the safety of members |
| If you register your phone for notifications in our phone app: the type of phone and its notification token | Being able to send notifications to that phone. We do not send any to phones at present | Contract |
| Agencies that you save or open | Your shortlist and recent list, and a view count for the agency, shown only from 5 viewers on | Contract; legitimate interests |
| IP address, browser type, sign-in times, attempts, and a log of important actions | Security, preventing misuse, proving decisions | Legitimate interests in a secure service; legal obligation |
| Messages to support and reports about content | Answering you and acting on reports | Contract; legitimate interests; legal obligation |
| Professional name, profile photo and country of an adult model, photographer or brand profile that is visible to members | Showing the member in the public directory, which anyone can see without signing in and search engines can index | Legitimate interests in a useful public directory of the industry. You can object by choosing Hide me from the public directory in My profile |
| Page views, page speed, referring page, device type and approximate location, measured by Vercel without cookies | Understanding which pages are used and keeping the site fast | Legitimate interests |

You have to give your name, email address, and the application and verification information needed for the role you apply for, because we cannot open or run an account without it. Other answers are your choice. The rows about our phone app apply only if you use it.

## Lawful bases

We rely on four lawful bases under Article 6 of the GDPR:

- Contract. We process what is needed to open and run your account, provide the features you ask for, and handle your membership.
- Legal obligation. We keep accounting records, respond to lawful requests from authorities and courts, and meet child protection and consumer law duties.
- Legitimate interests. We protect the site and its members, check new passwords against known data leaks, verify that applications and working relationships are genuine, publish a trustworthy directory, list adult members who are visible to members by name, photo and country in the public directory, and produce statistics that cannot identify anyone. We have weighed these interests against your rights, and you can object at any time.
- Consent. We rely on consent where you or your guardian choose an optional feature, such as making a model profile visible or allowing a young member to use member features. You can withdraw consent at any time; what was done before stays lawful.

Where we rely on legitimate interests, the internal processing record holds the full assessment. We do not use your data for advertising or sell it.

## Special categories of data

Reviews must not contain health, ethnicity, beliefs, sexuality, private life or similar material, and our rules forbid it. Automatic filters refuse contact details and comments on a model’s appearance before a person sees them; other signals are marked for a human moderator. Some identity documents, evidence, abuse reports, disputes or free text may nevertheless reveal special categories of data. When that happens, we use it only to verify an application or relationship, moderate content, decide a dispute or appeal, or defend a legal claim. We rely on Article 9(2)(f) for disputes, appeals and legal claims. Our processing record has the full mapping. We do not use special-category data for profiling or advertising.

## Where the data comes from

Most of it comes from you. Some comes from others:

- Another member may name you or your company in a review, a relationship or a document.
- A young model names a parent or guardian, whom we then invite by email.
- We may list an agency from public sources, such as its website or a company register.
- If you buy a membership in our phone app, Apple or Google tell us which product it is, its status and when it ends.
- If you sign in with Google or Apple, they confirm your name and email address. We keep nothing that opens your account there, and we do not store your picture.

## Google sign-in

If you choose to sign in with Google or create an account with Google, we access and store the following Google user data: your Google account ID, your name, your email address and whether Google has confirmed that email address. Google also sends your profile picture, which we do not store. We do not receive your Google password, your contacts or any other Google data. We keep no access tokens, refresh tokens or ID tokens.

We use Google user data only to create or open your account, confirm your email address, keep your account secure, prevent abuse and answer support requests. We do not use it for any other purpose.

We protect Google user data with encrypted connections (HTTPS), access controls and the other measures described in How we protect it. Only staff who need it to run the service or handle a support request can access it.

We keep Google user data for as long as your account exists. You can delete your account, download a copy of your data, correct it or ask us to delete it in Settings, Privacy, or by contacting us as described in Your rights and Data requests. We keep the limited records the law requires after deletion, as described in How long we keep it.

We do not share Google user data with other members, advertisers, data brokers or information resellers. We share it only with the service providers listed in Who works for us, which process it on our instructions to run the service, and with authorities or courts where the law requires it. We do not sell Google user data.

Our use of Google user data complies with the Google API Services User Data Policy, including the Limited Use requirements, and the Google APIs Terms of Service. We use Google APIs only to provide Google sign-in and comply with applicable law and third-party rights; we do not use Google APIs to encourage or promote illegal activity or violation of third-party rights. We do not use Google user data for targeted advertising, selling to data brokers, providing to information resellers, determining credit-worthiness, lending, user, personalized, retargeted or interest-based advertising, creating databases, or profiling. We do not use Google Workspace APIs or Google user data to develop, improve or train non-personalized or personalized AI or ML models. We do not use Google APIs or Google user data to generate, store or distribute AI-generated non-consensual intimate imagery (NCII).

If we change how we use Google user data, we notify users before the change takes effect, as described in Changes.

## Who can see what

| Data | You | Other members | The public | Our reviewers |
| Agency listing, published scores | Yes | Yes | Yes | Yes |
| Text of published reviews | Yes | Yes, with an active membership and subject to the visibility setting. Approved members without one can read a small fixed selection of published reviews of agencies, models, photographers and brands | {publicReviews} | Yes |
| Who wrote a review | Yes | Account type only | Account type only | Yes |
| Model, photographer or brand profile | Yes | If you make it visible | Name, photo and country only, if the profile is visible, you are 18 or over and you have not hidden it from the public directory | Yes |
| Evidence and identity documents | Yes | No | No | Only those who decide on the case |
| Financial reports | Yes | No | No | Only those who verify them |
| Date of birth, legal name, guardian | Yes | No | No | Only those who need it |

Your list of blocked accounts is shown to you and, if you are under 18, to your guardian. We do not tell the account that you blocked.

Evidence and identity documents are never shown to the other side in a review, relationship, dispute or appeal. An agency may still guess who wrote a review from what it describes. Keep that in mind when you write.

## Who works for us

We use a few service providers. We require them to use data only on our instructions and for the service we ask them to provide.

| Provider | Task | Where |
| Vercel | Runs the website, delivers pages, keeps technical logs of requests and errors, and measures page views and page speed in aggregate without cookies | Frankfurt, Germany, with a worldwide network that delivers pages |
| Railway | Database, encrypted files and encrypted backups | Amsterdam, Netherlands |
| Stripe | Payments. Card details go straight to Stripe and never reach us | EU and other countries |
| Our email delivery provider | Sends account emails, and alerts about faults to our team | EU and other countries |
| Google, Apple | Sign-in, only if you choose it. They decide themselves how they use your data | Worldwide |
| Apple App Store, Google Play | Sell the membership, take the payment and handle refunds, only if you buy in our phone app. We ask them about the purchase by its number. They decide themselves how they use your data, and we do not receive your card details | Worldwide |
| Have I Been Pwned | Checks new passwords against known data leaks. It receives only the first five characters of the password’s SHA-1 hash, from our server, without your name, email address or IP address | Worldwide |

We also give data to authorities or courts when the law obliges us, and to protect someone from serious harm.

## International transfers

Some providers are in the United States or use a worldwide network, so access from outside the European Economic Area cannot be ruled out. Where a transfer needs safeguards, we put an adequacy decision or the European Commission’s standard contractual clauses in place before relying on it, and we record the mechanism and a transfer impact assessment where required in our processor register. You can ask {contact} for a copy of the safeguards.

## How long we keep it

| Data | How long |
| Sign-in sessions | 14 days after the last use, and only as long as needed for the purposes described and for any period the law requires |
| Links to confirm an address or reset a password | 1 hour, and only as long as needed for the purposes described and for any period the law requires |
| Invitations to guardians | 7 days, and only as long as needed for the purposes described and for any period the law requires |
| Counters that stop too many attempts | One day, and only as long as needed for the purposes described and for any period the law requires |
| Account, profile and contact details | Until you ask for deletion, and only as long as needed for the purposes described and for any period the law requires |
| Identity, business and professional-proof documents | 12 months after the decision or the closing of the account, then deleted at the next manual review |
| Applications that were refused or withdrawn | 12 months after the decision or withdrawal, then deleted at the next manual review |
| Relationship and review evidence | 12 months after the review decision, the end of the relationship or the end of the case, then deleted at the next manual review |
| Published reviews and their history | As long as the listing exists, without your name after your account is deleted, and only as long as needed for the purposes described and for any period the law requires |
| Submitted financial reports, invoices, payment records and withdrawal requests | 10 years, then deleted at the next manual review |
| Audit log | As long as we need it to show how decisions were made and to protect the service. Its entries cannot be changed or deleted one by one |
| File access log | 24 months, then deleted at the next manual review |
| Support cases | 24 months after the case is closed, then deleted at the next manual review |
| Notifications | 12 months, then deleted at the next manual review |
| Data requests | 24 months after the request is closed, then deleted at the next manual review |
| Membership status | As long as the membership and your account exist |
| Purchases in our phone app | 10 years, then deleted at the next manual review |
| Accounts that you block | Until you lift the block, or you or the person you blocked has the account deleted, and only as long as needed for the purposes described and for any period the law requires |
| Notification token of your phone | Until you sign out on that phone, the app removes it or your account is deleted, and only as long as needed for the purposes described and for any period the law requires |
| Encrypted backups of the database | 30 days, then deleted when the next nightly backup is made. Data that we have deleted can stay in these copies until then |

Where the table says manual review, a person deletes the data. It does not happen automatically, so the data can stay until that review. We keep something longer only while a case or a legal claim needs it, or where the law requires it. We keep records that the law requires even after an account is deleted, as explained in the data requests policy.

## How we protect it

- Every uploaded file is encrypted with its own key before it is stored. Opening one needs permission, and every attempt is recorded.
- All connections are encrypted. Sign-in cookies are HttpOnly, SameSite and, on the live site, Secure.
- Staff see only the area they work in, and have to sign in with a second factor.
- Access follows a server-side permission matrix, and important decisions are written to a log that nobody can change.
- Sign-in, registration, password resets and codes are rate-limited.
- A new password that is found in a known data leak is refused.
- When something fails on the site, our team gets an email that names the part of the site and the kind of fault. It contains no personal data. Technical logs at our hosting provider can contain the address of the page and details of the error.
- The database is backed up every night. The backups are encrypted. Uploaded files are not part of them.

No system is perfectly safe. If a breach is likely to put you at high risk, we tell you without undue delay, and we tell the authority where the law requires it.

## Decisions by software

We make no decision with legal or similarly significant effect about you by software alone. Contact details and comments on a model’s appearance are refused automatically before a person sees them. Other automatic signals only mark text for a human moderator, and a person decides whether a review is published, rejected, restricted or removed. We do not build advertising profiles or rate people ourselves. Scores come only from published reviews.

## Your rights

You can ask us at any time to:

- give you a copy of your data, also in a form that another service can read
- correct what is wrong
- delete your data
- stop using it for a while, for example while a question is open
- stop a use that rests on our own interest
- end a consent that you gave. What was done before stays lawful

Most of this works directly in Settings, Privacy. The data requests policy explains how, also for people without an account. It is free, and we normally answer within one month. If a request is complex, the law allows two more months, and we tell you within the first month if we need them.

Ending a paid membership stops member-only features at the end of the paid period, but your account keeps basic access: you can still sign in, manage your data, download a copy and contact support. A member under 18 can exercise these rights through their verified guardian until they turn 18.

## Children

Members under 18 need a verified parent or guardian, who can do all of the above for them. We do not use children’s data for advertising or profiles, and we do not show their age, contact details, school or travel plans to other members. The child and guardian safety policy has the details.

## If something goes wrong

We keep a record of any personal data breach. Where a breach is likely to result in a risk to your rights and freedoms, we notify the Commission for Personal Data Protection without undue delay and, where required, within 72 hours of becoming aware of it. Where a breach is likely to result in a high risk to you, we tell you directly without undue delay, with what happened and what you can do. We do not publish details that would compromise an investigation or put anyone at risk.

## Complaints

You can complain at any time to the Commission for Personal Data Protection (CPDP), 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofia, Bulgaria, www.cpdp.bg, or to the supervisory authority where you live or work. You can also go to court. Please write to {contact} first, so we can try to put it right quickly.

## Changes

If we change this notice in a way that matters to you, including how we use Google user data, we tell members before it takes effect. The version and date are at the top.
`,

  cookies: `
A cookie is a small piece of text that a website stores in your browser. This page lists every cookie that MAD. uses. There are few, and none of them follows you.

## About the cookie banner

We show a short cookie banner so you know what we use. The law asks for your consent before a site stores anything that is not needed for what you asked it to do. We use only cookies that are needed to sign you in and keep your account safe, plus cookies that remember choices you make yourself: a display setting and the fact that you closed the cookie notice. Closing the banner does not accept any advertising or tracking; there are none.

We use no advertising or analytics cookies, no tracking pixels, no fingerprinting, and no content from other companies that could set cookies here. We also store nothing else in your browser, such as in its local storage.

Page views and page speed are measured in aggregate by our host, Vercel, without cookies and without recognising individual visitors. The counts tell us which pages are used and how fast they load. They are not used for advertising or profiling, and they are never combined with your account.

## The cookies we use

| Name | What it does | When it is set | How long it stays |
| mad.session_token | Keeps you signed in. It holds a random code, not your name or password | When you sign in | 14 days after your last visit, or until you sign out |
| mad.two_factor | Remembers that your password was right while you enter your 6-digit code | When you sign in with a second factor | 10 minutes |
| mad.state | Protects sign-in with Google or Apple, so that nobody can slip their own sign-in into yours | When you choose Google or Apple | 5 minutes |
| mad-theme | Remembers whether you want the light, dark or system appearance | When you change the appearance | 1 year |
| mad-cookie-banner | Remembers that you closed the cookie notice | When you close the cookie notice | 1 year |

All of them are set by MAD. itself and can be read only by this site. The three sign-in and security cookies are HttpOnly and SameSite, and on the live site they are Secure and start with “__Secure-”, which makes browsers send them only over an encrypted connection. The mad-theme and mad-cookie-banner cookies are SameSite=Lax, are not HttpOnly and are not Secure, because our own page sets them without a server round trip; mad-theme contains only “light”, “dark” or “system”, and mad-cookie-banner contains only “dismissed”.

If you only read public pages, leave the appearance as it is and leave the cookie banner open, we set no cookie at all.

## Other companies

Two things take you to another company’s site, which may use its own cookies there:

- Paying, or managing your payment, opens a page of Stripe. See the cookie policy on stripe.com.
- Signing in with Google or Apple opens a page of that company.

They cannot read our cookies, and we cannot read theirs.

## How to remove them

Signing out removes the sign-in cookies. Your browser can show, delete and block cookies, usually in its settings under privacy. If you block ours, you can still read the public pages, but you cannot sign in.

## If this changes

If we ever want to use a cookie that is not strictly needed, we will ask you first. Refusing will be as easy as agreeing, and the site will work the same. This page will list the cookie before it is used.

Questions? Write to {contact}.
`,

  subscriptions: `
These terms cover paid memberships. They are part of the agreement when you subscribe, together with the terms of use.

## What you pay for

A membership gives access to the features of your account type for one month at a time. The membership page shows what each type includes and what it costs.

A membership does not buy influence. It never changes a review, a score, a decision or the order of search results.

## Before you can pay

Checkout opens only after we have approved your application. Applying is free, and you are not obliged to subscribe afterwards. If a membership has no confirmed price, it cannot be bought yet and the page says so.

## Price and VAT

Prices are shown in euros and include VAT where it applies. The price you see is the total you pay each month, and checkout shows the same total before you confirm. There are no hidden fees.

## How the agreement is made

You choose the membership, check the summary on the payment page and confirm with your payment method. The agreement starts when Stripe confirms the payment. Access opens only after Stripe sends us a signed message confirming the successful payment; returning to our site does not open it by itself. If a discount code makes the membership free, there is no payment page: the agreement starts when you choose Start free membership, and access opens at once. We send a confirmation email, and you can find every receipt under Membership.

Stripe processes the payment. We never see your full card number.

## Renewal

The membership renews every month on the same day, at the same price, until you cancel. If you used a discount code, the price can change once, when the discount ends, as described under Discount codes. Your Membership page shows the date of the next payment.

## Discount codes

A discount code makes a membership free or cheaper, for a number of months or with no end date. Before you confirm, we show you the price with the code, how long it applies and the price after that. The confirmation email repeats them.

- Free for a number of months: you do not need a card. When the free time is over, the membership stops by itself and nothing is charged, unless you have chosen under Membership to keep it at the full price.
- Cheaper for a number of months: you pay the lower price for those months. After that, the membership renews every month at the full price we showed you before you confirmed, until you cancel.
- Free or cheaper with no end date: the free or lower price applies until the membership ends.

You can use a code when you start a membership, but not for one that is already running. Each person can use the same code only once. A code can have a last day or a limited number of uses, and we can stop a code that has not been used yet. A discount that has started continues for the time we showed you. If you end the membership earlier, the rest of the discount is lost.

The rules on cancelling, withdrawal and refunds in these terms also apply to a membership with a discount code.

## Cancelling

You can cancel at any time under Membership, Manage or cancel. No reason is needed, and there is no minimum term and no fee. You keep access until the end of the month that you have paid for, and nothing more is charged.

## When a paid membership ends

When a cancelled membership reaches the end of the paid month, member-only features stop and nothing more is charged. Your account keeps basic access: you can still sign in, manage your data, download a copy, contact support, read your own reports and reply to reviews, open disputes and appeals about you, and use the public pages. Your published reviews, replies and case history stay as described in the privacy notice. Your approved application stays on record, so you can subscribe again without applying anew.

## Your right of withdrawal

If you are a consumer in the European Union, you can withdraw from the agreement within 14 days of subscribing, without giving a reason.

To withdraw, use [Withdraw from contract here](/withdraw). It is linked at the bottom of every page and under Membership, and works without signing in. Enter your name and the email address of the account, then choose Confirm withdrawal here. We send you a confirmation by email at once, with your statement and the date and time we received it.

You can also send us a clear statement in another way before the 14 days are over, for example by writing to {contact}. You may use the model withdrawal form, but you do not have to. Complete and return it only if you wish to withdraw from the contract:

${withdrawalForm("{contact}").map((line) => `- ${line}`).join("\n")}

We confirm that we have received it and pay back what you paid, with the same payment method, within 14 days. If the service started at once at your request, we may keep a share for the days until you withdrew, where the law allows it.

Members who subscribe for their trade or profession, such as agencies, do not have this right by law.

## Refunds

MAD. memberships are a non-refundable service. A month that has started is not refunded, and no credit or partial refund is given for time not used, except as listed here. We refund only:

- a payment taken by mistake or twice
- the unused days of the paid month, in proportion, if we close your account without a breach on your side
- any amount that the law requires us to refund

Ask under Help within a reasonable time. Where a refund is due, we pay it with the same payment method. A full refund ends the membership at once. Your statutory rights, including the right of withdrawal described above and rights for faulty digital services, stay as they are.

## If a payment fails

{grace} Stripe may try the payment again, and you can change your card under Membership. Your data, reviews and reports stay safe meanwhile. If the payment does not succeed, the subscription ends.

## If we change a price

We tell you by email at least 30 days before a new price applies to you. You can cancel before that date. Without your agreement, no higher price is charged where the law asks for it.

## Members under 18

Only the verified parent or guardian can subscribe for a young member, and the agreement is with them.

## Problems

Write to {contact} first. If we cannot agree, you can complain to the Commission for Consumer Protection (KZP), www.kzp.bg, or ask its General Conciliation Commission to settle the dispute out of court, free of charge, at adr.kzp.bg. The terms of use explain your other options. For a data protection question, you can complain to the Commission for Personal Data Protection (CPDP).
`,

  reviews: `
Reviews on MAD. can affect someone’s work. These rules decide who may write one, what may be in it, how we check it and what the other side can do.

## Who may review whom

Every approved account type may review agencies, models, photographers and brands or clients where there is a verified professional relationship. Nobody can review themselves, their own agency, their own profile or someone they are guardian of. Freelance models can add local agency contracts and write reviews too.

## How we check that a review is genuine

Before anyone can write a review, we verify that the two sides worked together. The reviewer names the job and the dates, and uploads proof, such as a contract page, a booking confirmation or an invoice. A person compares it with the claim. There is one review for each verified relationship.

This means that published reviews come from people with a documented relationship. It does not mean that we were there, or that we confirm every statement.

## What to write about

Describe your own experience of the work: what was agreed, what happened and when. Be specific. Keep opinion and fact apart.

- Agencies are scored on financial transparency, payment reliability, booking opportunities, management, communication, accommodation, transportation, contract transparency and the overall experience, plus clear yes/no questions about rates, payments and expenses.
- Models are scored on professionalism, punctuality, communication, reliability, work ethic, attitude, adaptability, preparation, keeping to contracts and the overall experience. Nothing about appearance, body or private life is allowed.
- Photographers are scored on professionalism, communication, punctuality, respect, working environment, creative direction, image quality, image delivery, contract transparency and overall experience.
- Brands and clients are scored on professionalism, communication, punctuality, payment reliability, financial transparency, organisation, respect, working conditions, keeping to contracts and overall experience.

## What is never allowed

- Comments on appearance, body, weight, age, ethnicity, health, beliefs, sexuality, relationships or private life
- Names, contact details, addresses or documents of anyone
- Threats, insults and discrimination
- Accusing someone of a crime without evidence. If a crime happened, go to the police first
- Reviews written for money, a discount, work or any other favour, and reviews written under pressure
- Reviews about something you only heard of

## Automatic checks and moderation

Contact details and comments on a model’s appearance are refused automatically before a person sees them. Other automatic signals only mark wording for a closer look. A person makes every decision about publication, rejection, restriction or removal, and gives a reason.

Moderators cannot see whether either side pays for a membership. A moderator with a connection to either side cannot work on the case.

## What happens before publication

- A moderator reads every review and approves it or rejects it with a reason. After a rejection you can write a new one.
- For a writer under 18, the guardian approves the review first.
- The reviewed side then sees it and has {replyDays} to reply before it appears. Nothing is published early because someone complains, and nothing is held back because it is negative.

## Replies

The reviewed side can write one reply to each review, before or after publication. Replying is free. Replies follow the same rules, are read by a moderator and appear under the review.

## How scores are calculated

Each category is scored from 1 to 5. The overall figure is the average of all category scores in the published reviews, and each review counts the same. Averages appear only from {minimumReviews} on, always with the number of reviews. Reviews that are waiting, rejected, hidden or removed do not count. A disputed review counts until the dispute is decided.

## Disputes

The reviewed side can dispute a review that breaks these rules: there was no such relationship, a fact is wrong, it reveals private information, it discriminates, or there is a conflict of interest. Disagreeing with an opinion is not enough.

Both sides can add evidence. The review stays visible meanwhile, marked as disputed, unless it could cause serious harm. The decision is to keep the review, to have it changed, or to remove it. Both sides get the reasons and the rule it rests on.

## Appeals

Each side can appeal once. Somebody who has not decided in the case before looks at it again. If an appeal is not decided within a reasonable time, write to {contact} and we will look into the delay.

## Changing or withdrawing a review

You can withdraw your review at any time while no dispute is open. You can change it when a decision on a dispute asks for it. Earlier versions stay in our records, but are not shown.

## Misuse

We do not publish fake reviews, and we remove those we find. Anyone who invents a relationship, changes a document, pays for a review or puts pressure on a reviewer can lose their account. Reports that are clearly unfounded, made again and again, can also lead to limits.

## Payment has no influence

Nobody can pay to publish, change, hide, move or remove a review. That includes MAD.’s founder and its partners.
`,

  conduct: `
These guidelines apply to everyone on MAD.: models, agencies, photographers, brands, guardians and our own staff. They cover what you do here, and what you do elsewhere because of something published here.

## Be honest

- Use your real identity and your real role.
- Submit only documents that are genuine and complete enough to be understood. Cover what others have a right to keep private.
- State a conflict of interest when you have one.
- Correct a mistake when you notice it.

## Be respectful

- Talk about work, not about people’s looks, body, origin, beliefs or private life.
- No threats, insults, sexual remarks or pressure.
- Accept that others may see the same event differently.

## Protect confidences

- What you read on MAD. is for your own professional decisions. Do not copy it into other databases, send it around or post it.
- Do not try to find out who wrote a review, and do not name anyone you suspect.
- Never share data or pictures of young members.

## No retaliation

Do not punish someone for an honest review, reply or report. That includes cancelling bookings, withholding money, spreading rumours, or telling others not to work with them. Do not threaten a bad review to get something, and offering inducements for a good one is also retaliation.

We treat retaliation as seriously as a false review. Report it, also when it happens outside MAD.

## What agencies commit to

- Keep your listing correct and up to date.
- Claim only agencies that you may act for, and tell us when that ends.
- Explain commissions, deductions and who pays for travel and housing before a model agrees.
- Reply to criticism with facts, and without revealing private details about the person.

## What we commit to

- The same rules for everyone, including our founder and its partners
- Decisions by people, with reasons, and a second look when you ask for one
- No staff member decides a case they are connected to
- No one gets a better result by paying

## What happens after a breach

| Step | When |
| A note that explains the rule | A first, minor breach |
| Content rejected or removed | The content breaks a rule |
| Features limited for a time | Repeated breaches |
| Account suspended | Serious or continued breaches |
| Account closed | Forged documents, threats, or any danger to a child |

We look at how serious it was, what harm it caused, whether it was meant and whether it happened before. Serious cases can go straight to the last step. You are told the reason, and can ask for another person to look at it.

## Tell us

Use Report on the page in question, or write to {contact}. We do not tell the other side who reported them. If there is danger, call the emergency services first.
`,

  "child-safety": `
Many models start young. These rules are for members under 18, their parents or guardians, and everyone who works with them.

## When young people can join

Registration for people under 18 stays closed until a legal review is complete and the guardian process has been approved. The minimum age is set before registration opens. Until then nobody under 18 can apply. The rules below apply from the day registration opens.

## A parent or guardian comes first

Nobody under 18 can use member features without a parent or legal guardian who has agreed. We check the guardian’s identity and that they may act for the young person. The guardian has their own account and is the main contact.

If we find that someone under 18 registered as an adult, we pause the account until a guardian has agreed, or close it.

## What the guardian decides

- whether the account exists, and how data is used. Without these two consents there is no account
- whether other members can see the profile. It is hidden until the guardian allows it
- each review, each documented relationship and each financial report, before it is sent to us
- membership and payment

The guardian can change an optional consent at any time, download the young person’s data and ask for it to be deleted. If they withdraw from MAD., the account pauses, the profile is hidden and nothing waits for approval any longer.

## What others never see

We do not show the age, date of birth, city, school, address, contact details, guardian or travel plans of a young member. Visible profiles do not say that the person is under 18.

Reviews about young members cover professional conduct only, like all reviews about models. The same rules against comments on looks and body apply, and breaking them has stricter consequences.

## No contact through MAD.

There is no private messaging, no comments and no way to send a job offer. Adults cannot contact a young member through this site. If someone claims that they found your child on MAD. and contacts them directly, do not reply, and tell us.

## No profiling

We do not use data of young members for advertising, and do not build profiles from it.

## At 18

When a member turns 18, the guardian’s control ends by itself, and the account belongs to the young adult alone. The guardian no longer sees new activity.

## Advice for guardians

- Ask for the agency’s registered name and licence, and check both yourself.
- Never let a young person travel, or go to a casting or shoot, without an adult you trust.
- Contracts of minors have special rules, and working hours and school are regulated. Ask for advice in your country.
- No genuine agency needs nude or underwear pictures of a child, or asks for pictures to be kept secret.

## Report a concern

If a child is in immediate danger, call the emergency services. In the European Union the number is 112.

In many European countries you can also call 116 111, the helpline for children and young people, or 116 000 if a child is missing.

To report something on MAD., choose Report on the page and then the safety of a young person. These reports are looked at first. Without an account, write to {contact} and mark the message for child safety. Do not send us pictures of abuse. Give them to the police.

We pass information to the police when a child may be at risk, and we remove content and close accounts without warning in such cases.
`,

  "data-requests": `
You decide about your data. This page explains how to see, correct, move, pause or delete what MAD. holds about you, with or without an account.

## If you have an account

Open Settings, Privacy.

| What you want | How it works |
| A copy of your data | Choose Download a copy. You get one file at once, in a form another program can read |
| Correct something | Change your profile and settings yourself. For the rest, such as a date of birth, send a correction request |
| Delete your account | Send a deletion request. A person checks it and confirms when it is done |
| Pause the use of your data | Send a restriction request and tell us what it is about |
| Stop a use based on our own interest | Write to {contact} and tell us what it is about. We will handle it as an objection |
| End a consent | Change the setting, or write to us under Help |
| Move your data to another service | Choose Download a copy; the file is portable |

## If you have no account

You may be mentioned in a review or document, be a guardian who was invited, or work for a listed agency. Write to {contact} and tell us:

- what you want us to do
- which page, agency or email address it is about
- how we can reach you

Please do not send identity documents unless we ask for them.

## For someone under 18

The parent or guardian makes the request in their own account, for the young person they are responsible for. A young member can download their own data and ask for a correction, and can write to us about anything else. The guardian controls the account until the member turns 18.

## What happens next

- We confirm that we have your request.
- We check that it comes from you. For members, being signed in is enough in most cases. We ask for more only if there is real doubt, and delete what you send for this purpose afterwards.
- We answer within one month. If a request is complex, the law allows two more months. We tell you within the first month if we need them, and why.
- It is free. Only if requests are clearly unfounded or repeated too often may we refuse or ask for a reasonable fee.

## Before an account can be deleted

Your membership has to end first, so that nothing more is charged. Open disputes and appeals have to be decided, because the other side has a right to a decision. If you are the guardian of a young member, that account has to be settled first.

Deletion cannot be undone. Download a copy before you ask.

## What we cannot delete

Some records stay, without your name:

- published reviews, replies and the decisions about them, because deleting them would change what is said about others
- submitted financial reports that are part of statistics
- proof of consents, accepted policies and the log of decisions
- invoices and accounting records, for as long as the law asks

These records are kept only as long as needed for the purposes described and for any period the law requires. The privacy notice lists the periods.

If someone else wrote about you, we cannot change their words, but you can dispute the review, and we remove what breaks our rules.

## If you want removal from the directory

Agencies are listed as businesses. If a listing is wrong, or the agency has closed, tell us and we correct or remove it. If you are a sole trader and the listing shows personal data, you can object to it, and we look at your reasons.

Models, photographers and brands remove themselves from the public directory in My profile with Hide me from the public directory. It takes effect at once. Signed-in members can still see the profile while it is visible to members. To leave the member directory too, choose Hide my profile. Search engines can take some days to drop a page they already found.

## If you are not satisfied

Tell us, and a different person looks at it. You can complain at any time to the Commission for Personal Data Protection (CPDP), 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofia, Bulgaria, www.cpdp.bg, or to the supervisory authority where you live or work. You can also go to court.
`,
};

const days = (count: number) => (count === 1 ? "1 day" : `${count} days`);

/** The draft with the values that the site uses right now. */
export function legalDraft(slug: PolicySlug, settings: Settings): string {
  const reply = settings["reviews.reply_window_days"];
  const grace = settings["billing.grace_days"];
  const minimum = settings["reputation.minimum_reviews"];
  const values: Record<string, string> = {
    contact: process.env.SUPPORT_EMAIL || entity.email,
    replyDays: reply > 0 ? days(reply) : "the chance",
    minimumReviews: minimum === 1 ? "1 review" : `${minimum} reviews`,
    publicReviews: settings["visibility.public_agency_reviews"] === "full" ? "Yes" : "No, only averages and the number of reviews",
    grace: grace ? `If a payment fails, you keep access for ${days(grace)}. After that, member features pause until the payment succeeds.` : "If a payment fails, member features pause until it succeeds.",
  };
  return drafts[slug].trim().replace(/\{(\w+)\}/g, (_, name: string) => values[name]!);
}
