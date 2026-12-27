/** Every refusal a member can see. Keys are used by DomainError. */
const errors = {
  not_open: "MAD. is not open yet. Please come back soon.",
  unexpected: "Something went wrong on our side. Try again in a moment.",

  // Access
  not_signed_in: "Sign in to continue.",
  email_unverified: "Confirm your email address first. The link is in the message we sent you.",
  suspended: "This account is suspended. Contact support for details.",
  not_approved: "Your membership application has to be approved first.",
  membership_inactive: "This needs an active membership.",
  role_not_allowed: "Your account type cannot do this.",
  not_configured: "This is not available for your account type yet.",
  guardian_required: "A verified parent or legal guardian has to be in place first.",
  cannot_block_self: "You cannot block your own account or agency.",
  guardian_only: "Only the parent or legal guardian can do this.",
  staff_only: "You do not have access to this.",
  two_factor_required: "Sign in with your password and code, or with a passkey, before using administration.",
  not_owner: "You can only change your own records.",
  not_found: "This could not be found, or you do not have access to it.",
  rate_limited: "Too many attempts. Wait a few minutes and try again.",
  bad_origin: "This request did not come from the MAD. website.",

  // Validation
  invalid: "Check the highlighted answers.",
  required: "Enter an answer.",
  too_short: "Add a little more detail.",
  too_long: "This is too long. Shorten it.",
  bad_email: "Enter an email address, such as name@example.com.",
  bad_url: "Enter a full web address, starting with https://.",
  no_links: "Enter your name only, without a web address.",
  bad_date: "Enter a valid date.",
  date_in_future: "This date is in the future.",
  date_order: "The end date is before the start date.",
  bad_amount: "Enter an amount with numbers only, such as 1250.50.",
  bad_precision: "This currency does not use that many decimal places.",
  bad_currency: "Choose a currency from the list.",
  bad_country: "Choose a country from the list.",
  bad_choice: "Choose one of the options.",
  must_agree: "Tick this to continue.",
  files_required: "Upload at least one file.",
  bad_file: "One of the files could not be used. Remove it and upload it again.",
  file_type: "Upload a PDF, JPG, PNG or WebP file. This file’s contents do not match any of those.",
  file_size: "Each file can be up to 4 MB.",
  scores_incomplete: "Give every category a score from 1 to 5.",
  answers_incomplete: "Answer every yes or no question.",
  country_closed: "Applications from this country are not open yet.",

  bad_number: "Enter a whole number within the range shown.",
  subject_not_neutral: "This subject would show on a lock screen what the message is about. Keep it general, without words such as review, payment or guardian.",

  // State
  conflict: "This was changed by someone else. Reload the page and try again.",
  already_exists: "This has already been submitted.",
  role_exists: "This account already has a role. An administrator has to remove it before a different role can be added.",
  application_exists: "You already have an application in progress. Finish or withdraw it before starting another.",
  mail_failed: "The email could not be sent. Try again in a moment.",
  wrong_state: "This is no longer possible because the status has changed. Reload the page.",

  // Applications and guardians
  minors_closed: "Registration for people under 18 is not open yet. It opens once the guardian process has passed legal review.",
  below_minimum_age: "This is below the minimum age for registration.",
  guardian_same_email: "The guardian needs their own email address, different from the applicant’s.",
  guardian_email_mismatch: "Sign in with the email address the invitation was sent to.",
  guardian_is_minor: "A guardian has to be an adult.",
  invite_expired: "This invitation has expired. Ask for a new one.",
  invite_used: "This invitation has already been used.",
  consent_required: "Both required consents are needed before the application can go ahead.",
  checks_incomplete: "Every required check has to be marked as verified before approval.",
  guardian_unverified: "The guardian has to be verified before this application can be approved.",

  // Relationships and reviews
  relationship_required: "A verified professional relationship is needed before you can review.",
  relationship_direction: "Your account type cannot review this kind of profile.",
  own_organisation: "You cannot review yourself or your own organisation.",
  own_profile: "You cannot claim your own profile.",
  review_exists: "You have already reviewed this relationship.",
  appearance_content: "Reviews cover professional conduct only. Remove comments about appearance, body, age, ethnicity or private life.",
  contact_details: "Remove phone numbers, email addresses and home addresses from the text.",
  reply_exists: "A reply has already been submitted for this review.",
  not_reviewed_party: "Only the reviewed person or organisation can do this.",
  same_reviewer: "An appeal has to be decided by someone other than the person who decided the dispute.",
  conflict_of_interest: "You are connected to this case, so another reviewer has to handle it.",

  // Data requests
  erase_staff: "This person has a staff role. Remove it before deleting the account.",
  erase_guardian: "This person is the guardian of a member under 18. Handle that account first.",
  erase_subscription: "A membership is still running, or a payment was started in the last 24 hours. It has to end first.",
  erase_case: "A dispute, an appeal or a disputed report is still open. It has to be decided first.",

  // People, policies and settings
  own_account: "You cannot change your own access. Another administrator has to do it.",
  staff_account: "This person has a staff role, so only a super administrator can do this.",
  last_super_admin: "This is the last super administrator who can sign in. Give someone else the role first, and wait until they have turned on two-factor sign-in.",
  person_not_ready: "A staff role needs a confirmed email address and an account that is not suspended.",
  has_staff_role: "This person already has that staff role.",
  draft_exists: "There is already a draft of this policy. Edit or publish that one first.",
  policy_published: "Published versions cannot be changed. Create a new version instead.",

  // Finance
  outstanding_mismatch: "Outstanding has to equal the invoiced amount minus the received amount.",
  net_mismatch: "Net has to equal the gross booking value minus all deductions.",
  received_above_invoiced: "The received amount is higher than the invoiced amount.",
  deductions_above_gross: "Deductions are higher than the gross booking value.",
  invoice_details: "Add the invoice amount and date, or choose “Not invoiced yet”.",
  invoice_status_mismatch: "The invoice status does not match the amounts.",
  received_date_required: "Add the date the money was received.",

  // Billing
  price_unconfirmed: "The price for this account type is not confirmed yet, so membership cannot be activated.",
  price_mismatch: "Checkout is paused because the price at our payment provider is not a monthly price in euros with VAT included.",
  billing_unavailable: "Payments are not available right now. Try again later.",
  already_active: "This membership is already active.",
  pass_unknown: "This invitation code does not work. Check it, or ask us for a new one.",
  pass_waiting: "You have already accepted a free membership. It starts when your application is approved.",
  no_subscription: "There is no subscription to manage.",
  bad_signature: "The signature could not be verified.",
} as const;
export default errors;
