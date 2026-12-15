import type { PolicySlug } from "@/lib/domain/constants";

/**
 * Working drafts that describe how the software behaves today. A lawyer has to
 * review and complete them before launch. Facts that are not decided yet are in
 * square brackets. Published versions from the admin area replace these.
 */
export const legalDrafts: Record<PolicySlug, string[]> = {
  terms: [
    "## Who we are", "MAD. Model Agencies Directory is operated by [legal entity, registration number and address to be confirmed].",
    "## Your account", "You need to be approved before you can use member features. Give accurate information, keep your password to yourself, and tell us if someone else has used your account. Members under 18 need a parent or legal guardian who agrees and stays the main contact.",
    "## What you publish", "You are responsible for what you write. Reviews must be your own experience of a genuine professional relationship, and must follow the review policy. You keep your rights in your text and allow us to show it as part of the directory.",
    "## What we do", "We check applications, relationships and reviews with care, but we do not guarantee the quality, solvency, safety or conduct of any member or agency. [Liability terms to be confirmed.]",
    "## Ending an account", "You can close your account at any time. We may suspend an account that breaks these terms, and will give a reason. [Governing law and dispute resolution to be confirmed.]",
  ],
  privacy: [
    "## Who is responsible", "[Legal entity and data protection contact to be confirmed.]",
    "## What we collect", "Account details, application answers, documents you upload, reviews and replies, financial reports, membership status, and technical records needed for security. If you sign in with Google or Apple, they tell us your name and email address, and we keep nothing that opens your account there. Payment card details go directly to Stripe and never reach us.",
    "## Why we use it", "To decide on applications, verify relationships, run reviews and disputes, provide reports, manage memberships and keep the service secure. [Legal basis for each purpose to be confirmed.]",
    "## What stays private", "Date of birth, guardian details, identity documents, contracts, invoices, contact details and individual financial reports are never shown to other members. Files are encrypted, and each opening is recorded.",
    "## Who helps us", "Hosting and database in the European Union, payment processing by Stripe, and an email delivery service. [Full list, transfers and safeguards to be confirmed.]",
    "## How long we keep it", "[Retention periods to be confirmed for each type of data and country.]",
    "## Your rights", "You can ask for a copy, a correction, deletion or a restriction from your account settings. You can also complain to your data protection authority.",
  ],
  cookies: [
    "## Only what is needed", "We use a sign-in cookie to keep you signed in securely, and one cookie that remembers whether you prefer the light or dark appearance. Both are necessary for what you asked the site to do.",
    "## No tracking", "There are no advertising cookies and no third-party tracking. If this ever changes, we will ask for your consent first.",
  ],
  subscriptions: [
    "## Before you pay", "Checkout opens only after your application has been approved. You see the price, the monthly interval and any tax before you confirm.",
    "## Renewal", "The membership renews every month until you cancel.",
    "## Cancelling", "Cancel from your membership page at any time. Access continues until the end of the paid month. Cancelling does not remove your reviews or change anyone’s reputation.",
    "## Failed payments", "If a payment fails, member access pauses until it succeeds. [Grace period to be confirmed.]",
    "## Refunds and withdrawal", "[Refund rules and the statutory right of withdrawal for consumers to be confirmed.]",
  ],
  reviews: [
    "## Who can review", "Only members whose account type allows it, and only after we have verified a professional relationship with the person or agency.",
    "## What to write", "Describe what happened at work. Support serious claims with evidence. Do not comment on appearance, body, age, ethnicity, private life or relationships. Do not include contact details.",
    "## Before publication", "A moderator reads every review. The reviewed party can then reply. Replies follow the same rules.",
    "## Disputes and appeals", "The reviewed party can dispute a review. It stays visible while we decide unless it creates a serious risk. Each side can appeal once, and a different person decides.",
    "## Independence", "Nobody can pay to publish, change, hide or remove a review.",
  ],
  conduct: [
    "## Respect", "No threats, harassment, discrimination or pressure, on MAD. or because of something published here.",
    "## Honesty", "No fake accounts, invented relationships, altered documents, or reviews written for money or favours.",
    "## Retaliation", "Do not punish someone for an honest review, and do not use a review to punish someone.",
    "## Consequences", "We may reject content, pause features or close accounts, depending on how serious the breach is. You are told the reason and can ask for a second look.",
  ],
  "child-safety": [
    "## A guardian comes first", "Nobody under 18 can use MAD. without a parent or legal guardian who has agreed and whose identity and authority we have checked.",
    "## What the guardian controls", "The account, profile visibility, and every review and financial report. Consent can be withdrawn at any time, which pauses the account and hides the profile.",
    "## What is never shown", "Age, school, address, city, contact details and travel plans of a young member.",
    "## Contact", "There is no private messaging. Adults cannot contact young members through MAD.",
    "## Report a concern", "Use Report on any page. In immediate danger, call the emergency services in your country. [Dedicated child safety contact to be confirmed.]",
  ],
  "data-requests": [
    "## How to ask", "Signed-in members can request a copy, correction, deletion or restriction in Settings, under Privacy. Guardians can ask for the young member they are responsible for.",
    "## What happens next", "We confirm who you are, then answer within the time the law allows. [Deadline and contact for people without an account to be confirmed.]",
    "## Limits", "Some records have to be kept for a time, such as invoices, or the history of a dispute. We tell you if that applies.",
  ],
};
