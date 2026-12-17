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
  applicationReceived: {
    subject: "We received your application",
    body: "Thank you for applying to MAD. Your membership application has reached our reviewers. We will email you when there is news, and you can follow its progress in your account at any time.",
    action: "View your application",
  },
  applicationApproved: {
    subject: "There is an update on your MAD. account",
    body: "Your membership application was approved. Open your application to activate your membership.",
    action: "Open your application",
  },
  applicationRejected: {
    subject: "There is an update on your MAD. account",
    body: "There is a decision on your membership application. Open your application to read the reason.",
    action: "Open your application",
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
