/**
 * Subjects stay neutral on purpose: they show on lock screens and in shared
 * inboxes, so they never mention reviews, money, guardians or decisions.
 */
const mail = {
  greeting: "Hello {name},",
  signature: "MAD. Model Agencies Directory",
  footer: "You received this because of activity on your MAD. account. MAD. never asks for your password by email.",
  verify: {
    subject: "Confirm your email address",
    body: "Confirm this address to continue with your MAD. registration. The link works for one hour.",
    action: "Confirm email address",
  },
  reset: {
    subject: "Choose a new password",
    body: "Someone asked to reset the password for this account. If it was you, choose a new one within one hour. If not, you can ignore this message and your password stays the same.",
    action: "Choose a new password",
  },
  passwordChanged: {
    subject: "Your password was changed",
    body: "The password for your MAD. account was just changed. If this was not you, reset it now and contact support.",
    action: "Open security settings",
  },
  twoFactorChanged: {
    subject: "Your sign-in settings changed",
    body: "Two-factor sign-in was turned on or off for your MAD. account. If this was not you, reset your password now and contact support.",
    action: "Open security settings",
  },
  guardianInvite: {
    subject: "Your consent is requested",
    body: "{minor} is applying to MAD., a professional directory for the modelling industry, and named you as their parent or legal guardian. Nothing goes ahead without you. Open the link to read what is involved, then decide. It works for 7 days.",
    action: "Read and decide",
  },
  withdrawal: {
    subject: "We received your withdrawal",
    body: "We received your withdrawal on {receivedAt}. Your statement: {statement} We will pay back what you paid, with the same payment method, within 14 days of that date, and end the membership. Keep this message as your confirmation.",
    statement: "“I withdraw from my agreement for a {membership}. Subscribed on: {subscribedOn}. Name: {name}. Email address of the account: {email}.”",
    anyMembership: "MAD. membership",
    notGiven: "not given",
  },
  contract: {
    subject: "Confirmation of your MAD. membership",
    intro: "This confirms your agreement for: {membership}, concluded on {date}. Please keep this message.",
    price: "Price: {price} every month, including VAT where it applies. The membership renews every month on the same day, at the same price, until you cancel.",
    priceDiscount: "Price: {price} every month until {date}, then {full} every month, including VAT where it applies. The membership renews every month on the same day until you cancel.",
    priceFree: "Price: free, with no end date. Nothing is charged.",
    priceFreeUntil: "Price: free until {date}. The membership then stops by itself, and nothing is charged.",
    cancel: "Cancelling: you can cancel at any time, without a reason or a fee. Open {url} and choose Manage or cancel. You keep access until the end of the month you paid for.",
    startNow: "You asked us to start the membership immediately. If you withdraw within 14 days, you pay for the days you have used.",
    withdrawal: "Right of withdrawal: if you subscribed as a consumer, you can withdraw within 14 days of the date above, without giving a reason. Use {url}, which works without signing in, or send us the form below or any other clear statement.",
    form: "Model withdrawal form (complete and return this form only if you wish to withdraw from the contract):",
    conformity: "Consumers have a legal guarantee that the digital service conforms to the agreement.",
    company: "Your contract is with {company}, company number (UIC) {uic}, {address}. Questions and complaints: {contact}, {phone}.",
    terms: "Terms of use: {terms}\nSubscription terms: {subscriptions}",
    action: "Open your membership",
    checkout: "You will pay {price} every month, including VAT where it applies, until you cancel.",
    checkoutDiscount: "You will pay {price} every month for {months, plural, one {# month} other {# months}}, then {full} every month, including VAT where it applies, until you cancel.",
  },
  applicationReceived: {
    subject: "We received your application",
    body: "Thank you for applying to MAD. Your membership application has reached our reviewers. We will email you when there is news, and you can follow its progress in your account at any time.",
    action: "View your application",
  },
  applicationApproved: {
    subject: "There is an update on your MAD. account",
    body: "Your membership application was approved. Continue to your membership page to activate it.",
    action: "Activate your membership",
  },
  applicationApprovedFree: {
    subject: "There is an update on your MAD. account",
    body: "Your membership application was approved and your membership is active. There is nothing left to set up.",
    action: "Open MAD.",
  },
  applicationRejected: {
    subject: "There is an update on your MAD. account",
    body: "There is a decision on your membership application. Open your application to read the reason.",
    action: "Open your application",
  },
  membershipCancelled: {
    subject: "A change to your MAD. membership",
    body: "Your membership is cancelled. You keep access until {date}, and nothing more is charged. If you change your mind before then, choose Keep my membership on your membership page.",
    action: "Open your membership",
  },
  membershipResumed: {
    subject: "A change to your MAD. membership",
    body: "Your membership continues, and the cancellation is undone. The next payment is on {date}.",
    action: "Open your membership",
  },
  membershipEnded: {
    subject: "A change to your MAD. membership",
    body: "Your membership has ended. Your account, reviews and records are still here. If you want to come back, you can subscribe again from your membership page.",
    action: "Open your membership",
  },
  saleDocument: {
    subject: "A document for your MAD. account",
    body: "Thank you. We received your payment of {amount} on {date}. The sale document, number {number}, is attached to this email. Keep it for your records.\n\nПолучихме Вашето плащане. Документът за продажбата е приложен към този имейл.",
    action: "Open your membership",
  },
  saleRefund: {
    subject: "A change to your MAD. account",
    body: "We returned {amount} to your card on {date}, for sale document number {number}. Your bank can take a few days to show it.\n\nВърнахме сумата по Вашата карта. Банката може да я покаже след няколко дни.",
  },
  auditFile: {
    subject: "MAD. file for НАП, {month}, version {version}",
    body: "The audit file for {month} is attached. Send it to НАП by {deadline}, with the electronic signature of the company.\n\nSales: {sales}\nTotal: {total}\nRefunded in this month: {refunds}\n\nIf you already sent an earlier version for this month, this one replaces it.",
    test: "This file contains test payments. Do not send it to НАП.",
    action: "Open the sale documents",
  },
  newApplication: {
    subject: "New application to review",
    body: "A {role} application was just submitted on MAD. Open it in the admin area to review it.",
    updatedBody: "A {role} application was updated and is ready for review again. Open it in the admin area.",
    action: "Review the application",
  },
  update: {
    subject: "There is an update on your MAD. account",
    body: "Sign in to see the details. For your privacy they are not included in this message.",
    action: "Open MAD.",
  },
};
export default mail;
