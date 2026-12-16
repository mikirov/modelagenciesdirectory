import type { PolicySlug } from "@/lib/domain/constants";
import type { Settings } from "@/lib/domain/settings";

/**
 * Working drafts that describe how the software behaves today. A lawyer has to
 * review them before launch. What is not decided yet is in square brackets.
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

MAD. Model Agencies Directory (“MAD.”, “we”) is operated by [legal entity, registration number, registered address and VAT number to be confirmed]. MAD. was founded by VÈLISHE Model Management, a modelling agency. VÈLISHE and its partners are listed, reviewed and moderated by the same rules as everyone else, and their profiles carry a visible notice.

You can reach us at {contact}. This is also the contact point for authorities and for anyone who wants to report illegal content. You can write in English [other languages to be confirmed].

## What MAD. is, and what it is not

MAD. is a directory of modelling agencies with reviews by people who documented that they worked together. Members can also keep private records of bookings and payments.

MAD. is not an agency, an employer, a casting service or a marketplace. We do not arrange work, negotiate contracts, hold money for members or take a share of anyone’s earnings. There is no private messaging between members.

## Opening an account

- You need a confirmed email address, and you have to give your own legal name. Other members never see it.
- One person, one account. You may hold more than one account type if each is approved.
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

People make every decision about reviews, replies, reports and accounts. Software helps them: it refuses text that contains contact details or comments on someone’s body, and marks wording that a moderator should look at, such as accusations of a crime. It never publishes, rejects or removes anything on its own judgement of the content.

If we reject, hide or remove something, or limit an account, we tell the person concerned what we decided, which rule it rests on and how to object. Reviews can be disputed, and each side can appeal once. Somebody else decides the appeal. For anything else, write to us from Help. You can also use any out-of-court body or court that is open to you by law.

## Reporting content

Members can report a listing, profile or review on its own page. Anyone else can write to {contact}. Tell us where the content is, why you think it is illegal or breaks our rules, and how to reach you. You do not have to give your name when it is about the sexual abuse of a child. We confirm that we have received a report, decide without undue delay and tell you the outcome.

If someone is in danger, call the emergency services first.

## Order of search results

Agencies are listed by name, unless you choose another order: place, reputation or last update. Reputation means the average of published reviews. Agencies without enough reviews come last in that order. Payment, membership and advertising have no effect on the order. There are no paid positions.

## Membership and payment

Some features need a paid membership. Prices, renewal, cancellation and the right of withdrawal are explained in the subscription terms. Replying to a review, opening a dispute, appealing and claiming a listing are always free.

## Limiting or closing an account

You can close your account at any time, under Settings, Privacy. A running membership has to end first, and open disputes have to be decided.

We may limit or suspend an account that breaks these terms. We choose the mildest step that works, and consider how serious the breach is and whether it happened before. We give notice first unless waiting could cause harm or the law does not allow it. If we close an account without a breach on your side, we refund the unused part of a paid month.

## What we are responsible for

We check applications, relationships and reviews with care. We cannot promise that every statement by a member is correct or complete, and we do not guarantee the quality, solvency, safety or conduct of anyone listed. Decide for yourself before you sign, travel or pay, and take advice where a contract matters.

We try to keep the site available, but it can be interrupted for maintenance or by faults outside our control.

Nothing in these terms limits liability that cannot be limited by law, such as for intent, gross negligence, or injury to life, body or health, and nothing takes away your rights as a consumer. [Further liability terms to be confirmed.]

## Changes to these terms

We may change these terms when the service, the law or a security need changes. We tell members at least 30 days before a change that affects them, and you can close your account before it starts. Earlier versions stay on record, with the version that you accepted and when.

## Law and disputes

[Governing law and place of jurisdiction to be confirmed.] If you are a consumer, you also keep the protection of the mandatory rules of the country where you live, and you can bring a case there. Please write to us first. Most problems can be solved faster that way.
`,

  privacy: `
This notice explains which personal data MAD. uses, why, who can see it and what you can decide. It covers visitors, members, guardians, and people who are mentioned in reviews or documents.

## The short version

- We ask for what we need to check that people and their working relationships are real, and no more.
- Evidence, contracts, invoices, dates of birth and contact details are never shown to other members.
- Published reviews show the writer’s account type, not their name.
- There is no advertising, no tracking across sites and no sale of data.
- You can download your data, correct it or ask for deletion in your account.

## Who is responsible

[Legal entity and registered address to be confirmed] is responsible for your data. Write to {contact} with any question about privacy. [Data protection officer or representative, if one is required, to be confirmed.]

## What we collect, and why

| Data | What we use it for | Legal basis |
| Name, email address, password (stored only as a hash), time zone | Running your account and telling you about it | Agreement with you |
| Application answers and proof: date of birth, work history, links, identity, business and professional documents | Deciding on your application and preventing false accounts | Agreement with you; our interest in a trustworthy directory |
| Guardian’s name, email address, relationship, identity and consents | Protecting members under 18 | Legal duty; consent of the guardian; our interest in protecting children |
| Relationships, and documents that prove them | Deciding who may review whom | Our interest, and that of the people reviewed, in genuine reviews |
| Reviews, scores, replies, disputes and appeals | Publishing and moderating the directory | Agreement with you; the public’s interest in reliable information |
| Bookings, invoices, payments and deductions that you enter | Your private records, and their verification if you submit them | Agreement with you |
| Verified reports, without names, in groups | Industry statistics in which nobody can be recognised | Our interest in transparency in the industry |
| Membership, payment status and Stripe customer number | Giving access to paid features, accounting | Agreement with you; legal duty for accounting records |
| Agencies that you save or open | Your shortlist and recent list, and a view count for the agency, shown only from 5 viewers on | Agreement with you; our interest |
| IP address, browser type, sign-in times, attempts, and a log of important actions | Security, preventing misuse, proving decisions | Our interest in a secure service; legal duty |
| Messages to support and reports about content | Answering you and acting on reports | Agreement with you; legal duty |

Where we rely on our own interest, we have weighed it against yours, and you can object. You have to give the data marked as required, because we cannot open or run an account without it. Everything else is your choice.

## Where the data comes from

Most of it comes from you. Some comes from others:

- Another member may name you or your company in a review, a relationship or a document.
- A young model names a parent or guardian, whom we then invite by email.
- We may list an agency from public sources, such as its website or a company register.
- If you sign in with Google or Apple, they confirm your name and email address. We keep nothing that opens your account there, and we do not store your picture.

## Who can see what

| Data | You | Other members | The public | Our reviewers |
| Agency listing, published scores | Yes | Yes | Yes | Yes |
| Text of published reviews | Yes | Yes, with an active membership | {publicReviews} | Yes |
| Who wrote a review | Yes | Account type only | Account type only | Yes |
| Model profile | Yes | If you make it visible | No | Yes |
| Evidence and identity documents | Yes | No | No | Only those who decide on the case |
| Financial reports | Yes | No | No | Only those who verify them |
| Date of birth, legal name, guardian | Yes | No | No | Only those who need it |

An agency may be able to guess who wrote a review from what it describes. Keep that in mind when you write.

## Who works for us

We use a few service providers. They may use data only to do their work for us, under a contract.

| Provider | Task | Where |
| Vercel | Runs the website | Frankfurt, Germany, with a worldwide network that delivers pages |
| Railway | Database and encrypted files | Amsterdam, Netherlands |
| Stripe | Payments. Card details go straight to Stripe and never reach us | EU and other countries |
| [Email provider to be confirmed] | Sends account emails | [To be confirmed] |
| Google, Apple | Sign-in, only if you choose it. They decide themselves how they use your data | Worldwide |

Some of these companies belong to groups in the United States, so access from outside the European Economic Area cannot be ruled out. For this we rely on an adequacy decision or the European Commission’s standard contractual clauses [safeguard for each provider to be confirmed]. Ask us for a copy.

We also give data to authorities or courts when the law obliges us, and to protect someone from serious harm.

## How long we keep it

| Data | How long |
| Sign-in sessions | 14 days after the last use |
| Links to confirm an address or reset a password | 1 hour |
| Invitations to guardians | 7 days |
| Counters that stop too many attempts | Deleted every day |
| Account and profile | Until you ask for deletion |
| Published reviews and their history | As long as the listing exists, without your name after your account is deleted |
| Identity documents and evidence | [Period to be confirmed] |
| Applications that were refused or withdrawn | [Period to be confirmed] |
| Invoices and accounting records | [Period required by national law to be confirmed] |
| Log of important actions | [Period to be confirmed] |

## When you delete your account

We delete your name, contact details, profile, date of birth, application answers, documents, messages to support and sign-in data. Some records stay without your name: reviews and the decisions about them, because removing them would change what is published about others; submitted financial reports; consents; and invoices that the law makes us keep. Data in backups disappears when the backup expires [period to be confirmed].

Ask us if you also want your customer record at Stripe deleted.

## How we protect it

- Every file is encrypted with its own key before it is stored. Opening one needs permission, and is recorded.
- All connections are encrypted.
- Staff see only the area they work in, and have to sign in with a second factor.
- Important decisions are written to a log that nobody can change.

No system is perfectly safe. If a breach is likely to put you at high risk, we tell you without undue delay, and we tell the authority where the law requires it.

## Decisions by software

We make no decision about you by software alone. Automatic checks mark text for a moderator, and a person decides. We do not build profiles for advertising or rate people ourselves. Scores come only from published reviews.

## Your rights

You can ask us at any time to:

- give you a copy of your data, also in a form that another service can read
- correct what is wrong
- delete your data
- stop using it for a while, for example while a question is open
- stop a use that rests on our own interest
- end a consent that you gave. What was done before stays lawful

Most of this works directly in Settings, Privacy. The page about data requests explains how, also for people without an account. It is free, and we normally answer within one month.

You can also complain to a data protection authority, for example where you live or work. [Lead authority to be confirmed.]

## Children

Members under 18 need a verified parent or guardian, who can do all of the above for them. We do not use children’s data for advertising or profiles. The child and guardian safety policy has the details.

## Changes

If we change this notice in a way that matters to you, we tell members before it takes effect. The version and date are at the top.
`,

  cookies: `
A cookie is a small piece of text that a website stores in your browser. This page lists every cookie that MAD. uses. There are few, and none of them follows you.

## Why you see no cookie banner

The law asks for your consent before a site stores anything that is not needed for what you asked it to do. We use only cookies that are needed to sign you in and keep your account safe, and one that remembers a display setting after you change it yourself. So there is nothing to agree to.

We use no advertising or analytics cookies, no tracking pixels, no fingerprinting, and no content from other companies that could set cookies here. We also store nothing else in your browser, such as in its local storage.

## The cookies we use

| Name | What it does | When it is set | How long it stays |
| mad.session_token | Keeps you signed in. It holds a random code, not your name or password | When you sign in | 14 days after your last visit, or until you sign out |
| mad.two_factor | Remembers that your password was right while you enter your 6-digit code | When you sign in with a second factor | 10 minutes |
| mad.state | Protects sign-in with Google or Apple, so that nobody can slip their own sign-in into yours | When you choose Google or Apple | 5 minutes |
| mad-theme | Remembers whether you want the light or dark appearance | When you change the appearance | 1 year |

All of them are set by MAD. itself and can be read only by this site. On the live site, the first three start with “__Secure-”, which makes browsers send them only over an encrypted connection.

If you only read public pages and leave the appearance as it is, we set no cookie at all.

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

A membership gives access to the features of your account type for one month at a time. The membership page shows what each type includes and what it costs. Prices are in euros, and you see the total with any tax before you confirm.

A membership does not buy influence. It never changes a review, a score, a decision or the order of search results.

## Before you can pay

Checkout opens only after we have approved your application. Applying is free, and you are not obliged to subscribe afterwards. If a price is shown as “to be confirmed”, that membership cannot be bought yet.

## How the agreement is made

You choose the membership, check the summary on the payment page and confirm with your payment method. The agreement starts when Stripe confirms the payment. You then get access, and a confirmation by email [receipt and confirmation text to be confirmed]. You can find all receipts under Membership.

Stripe processes the payment. We never see your full card number.

## Renewal

The membership renews every month on the same day, at the same price, until you cancel. Your Membership page shows the date of the next payment.

## Cancelling

You can cancel at any time under Membership, Manage or cancel. No reason is needed, and there is no minimum term and no fee. You keep access until the end of the month that you have paid for, and nothing more is charged.

Cancelling does not remove your reviews, change anyone’s score or close your account. You can still read your own financial reports, reply to reviews about you, open disputes and manage your data.

## Your right of withdrawal

If you are a consumer in the European Union, you can withdraw from the agreement within 14 days of subscribing, without giving a reason.

To withdraw, use [Withdraw from contract here](/withdraw). It is linked at the bottom of every page and under Membership, and works without signing in. Enter your name and the email address of the account, then choose Confirm withdrawal here. We send you a confirmation by email at once, with your statement and the date and time we received it.

You can also send us a clear statement in another way before the 14 days are over, for example by writing to {contact}. You may use this text:

“I withdraw from my agreement for a MAD. membership. Subscribed on: … Name: … Email address of the account: … Date: …”

We confirm that we have received it and pay back what you paid, with the same payment method, within 14 days. If you asked us to start at once, we may keep a share for the days until you withdrew. [How the request to start at once is recorded to be confirmed.]

Members who subscribe for their trade or profession, such as agencies, do not have this right by law.

## Refunds

Outside the right of withdrawal, a month that has started is normally not refunded. We do refund:

- a payment taken by mistake or twice
- the unused part of the month if we close your account without a breach on your side
- the time during which a main feature did not work through our fault, if it was more than short

Ask under Help within a reasonable time. A full refund ends the membership at once. Your rights under consumer law for faulty digital services stay as they are. [Further refund rules to be confirmed.]

## If a payment fails

{grace} Stripe may try the payment again, and you can change your card under Membership. Your data, reviews and reports stay safe meanwhile. If the payment does not succeed, the subscription ends.

## If we change a price

We tell you by email at least 30 days before a new price applies to you. You can cancel before that date. Without your agreement, no higher price is charged where the law asks for it.

## Members under 18

Only the verified parent or guardian can subscribe for a young member, and the agreement is with them.

## Problems

Write to {contact} first. If we cannot agree, the terms of use explain your further options.
`,

  reviews: `
Reviews on MAD. can affect someone’s work. These rules decide who may write one, what may be in it, how we check it and what the other side can do.

## Who may review whom

| Account | May review |
| Represented model | Mother agencies and local agencies |
| Mother agency | Local agencies and models |
| Local agency | Models |
| Photographer, brand or client | Models |
| Freelance model | Nobody |

Nobody can review themselves, their own agency or someone they are guardian of.

## How we check that a review is genuine

Before anyone can write a review, we verify that the two sides worked together. The reviewer names the job and the dates, and uploads proof, such as a contract page, a booking confirmation or an invoice. A person compares it with the claim. There is one review for each verified relationship.

This means that published reviews come from people with a documented relationship. It does not mean that we were there, or that we confirm every statement.

## What to write about

Describe your own experience of the work: what was agreed, what happened and when. Be specific. Keep opinion and fact apart.

- Agencies are scored on financial transparency, payment reliability, booking opportunities, management, communication, accommodation, contract transparency and the overall experience.
- Models are scored on professionalism, punctuality, communication, reliability, work ethic and keeping to contracts. Nothing else.

## What is never allowed

- Comments on appearance, body, weight, age, ethnicity, health, beliefs, sexuality, relationships or private life
- Names, contact details, addresses or documents of anyone
- Threats, insults and discrimination
- Accusing someone of a crime without evidence. If a crime happened, go to the police first
- Reviews written for money, a discount, work or any other favour, and reviews written under pressure
- Reviews about something you only heard of

## What happens before publication

- Software refuses text with contact details or comments on someone’s body, and marks wording that needs a closer look. It makes no other decision.
- A moderator reads every review. They approve it or reject it with a reason. After a rejection you can write a new one.
- For a writer under 18, the guardian approves the review first.
- The reviewed side then sees it and has {replyDays} to reply before it appears. Nothing is published early because someone complains, and nothing is held back because it is negative.

Moderators cannot see whether either side pays for a membership. A moderator with a connection to either side cannot work on the case.

## Replies

The reviewed side can write one reply to each review, before or after publication. Replying is free. Replies follow the same rules, are checked in the same way and appear under the review.

## How scores are calculated

Each category is scored from 1 to 5. The overall figure is the average of all category scores in the published reviews, and each review counts the same. Averages appear only from {minimumReviews} on, always with the number of reviews. Reviews that are waiting, rejected, hidden or removed do not count. A disputed review counts until the dispute is decided.

## Disputes

The reviewed side can dispute a review that breaks these rules: there was no such relationship, a fact is wrong, it reveals private information, it discriminates, or there is a conflict of interest. Disagreeing with an opinion is not enough.

Both sides can add evidence. The review stays visible meanwhile, marked as disputed, unless it could cause serious harm. The decision is to keep the review, to have it changed, or to remove it. Both sides get the reasons and the rule it rests on.

## Appeals

Each side can appeal once. Somebody who has not decided in the case before looks at it again. [Target times for decisions to be confirmed.]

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

Do not punish someone for an honest review, reply or report. That includes cancelling bookings, holding back money, spreading rumours, or telling others not to work with them. Do not threaten with a bad review to get something, and do not offer anything for a good one.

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
| Content is rejected or removed | The content breaks a rule |
| Features are limited for a time | Repeated breaches |
| The account is suspended | Serious or continued breaches |
| The account is closed | Forged documents, threats, or any danger to a child |

We look at how serious it was, what harm it caused, whether it was meant and whether it happened before. Serious cases can go straight to the last step. You are told the reason, and can ask for another person to look at it.

## Tell us

Use Report on the page in question, or write to {contact}. We do not tell the other side who reported them. If there is danger, call the emergency services first.
`,

  "child-safety": `
Many models start young. These rules are for members under 18, their parents or guardians, and everyone who works with them.

## When young people can join

Registration for people under 18 opens only after a legal review, and the youngest age is decided for each country. Until then nobody under 18 can apply. The rules below apply from the day it opens.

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

To report something on MAD., choose Report on the page and then the safety of a young person. These reports are looked at first. Without an account, write to {contact} [dedicated child safety contact to be confirmed]. Do not send us pictures of abuse. Give them to the police.

We pass information to the police when a child may be at risk, and we remove content and close accounts without warning in such cases.
`,

  "data-requests": `
You decide about your data. This page explains how to see, correct, move or delete what MAD. holds about you, with or without an account.

## If you have an account

Open Settings, Privacy.

| What you want | How it works |
| A copy of your data | Choose Download a copy. You get one file at once, which another program can also read |
| Correct something | Change your profile and settings yourself. For the rest, such as a date of birth, send a correction request |
| Delete your account | Send a deletion request. A person checks it and confirms when it is done |
| Pause the use of your data | Send a request and tell us what it is about |
| End a consent, or object | Change the setting, or write to us under Help |

## If you have no account

You may be mentioned in a review or document, be a guardian who was invited, or work for a listed agency. Write to {contact} and tell us:

- what you want us to do
- which page, agency or email address it is about
- how we can reach you

Please do not send identity documents unless we ask for them.

## For someone under 18

The parent or guardian makes the request in their own account, for the young person they are responsible for. A young member can download their own data and ask for a correction, and can write to us about anything else.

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
- proof of consents and the log of decisions
- invoices, for as long as the law asks

If someone else wrote about you, we cannot change their words, but you can dispute the review, and we remove what breaks our rules.

## If you want removal from the directory

Agencies are listed as businesses. If a listing is wrong, or the agency has closed, tell us and we correct or remove it. If you are a sole trader and the listing shows personal data, you can object to it, and we look at your reasons.

## If you are not satisfied

Tell us, and a different person looks at it. You can also complain to a data protection authority at any time, for example in the country where you live or work, or go to court.
`,
};

const days = (count: number) => (count === 1 ? "1 day" : `${count} days`);

/** The draft with the values that the site uses right now. */
export function legalDraft(slug: PolicySlug, settings: Settings): string {
  const reply = settings["reviews.reply_window_days"];
  const grace = settings["billing.grace_days"];
  const minimum = settings["reputation.minimum_reviews"];
  const values: Record<string, string> = {
    contact: process.env.SUPPORT_EMAIL || "[contact address to be confirmed]",
    replyDays: reply > 0 ? days(reply) : "the chance",
    minimumReviews: minimum === 1 ? "1 review" : `${minimum} reviews`,
    publicReviews: settings["visibility.public_agency_reviews"] === "full" ? "Yes" : "No, only averages and the number of reviews",
    grace: grace ? `If a payment fails, you keep access for ${days(grace)}. After that, member features pause until the payment succeeds.` : "If a payment fails, member features pause until it succeeds.",
  };
  return drafts[slug].trim().replace(/\{(\w+)\}/g, (_, name: string) => values[name]!);
}
