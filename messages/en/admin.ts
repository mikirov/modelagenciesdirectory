const admin = {
  title: "Administration",
  nav: {
    label: "Administration", home: "Overview", queues: "Queues", records: "Records", platform: "Platform", back: "Back to my account",
    applications: "Applications", verification: "Guardian checks", claims: "Agency claims", relationships: "Relationships", reviews: "Review moderation",
    cases: "Disputes and appeals", reports: "Financial reports", abuse: "Abuse reports", support: "Support", privacy: "Data requests",
    agencies: "Agencies", models: "Models", photographers: "Photographers", users: "People", billing: "Billing", audit: "Audit log", policies: "Policies", settings: "Settings",
  },
  common: {
    search: "Search", searchHelp: "Name or email", filter: "Apply", status: "Status", role: "Account type", all: "All", submitted: "Submitted", applicant: "Applicant",
    open: "Open", none: "Nothing here", noneBody: "Nothing matches this view.", reason: "Reason", internalNote: "Internal note", internalNoteHelp: "Only staff can see this.",
    message: "Message to the member", messageHelp: "The member reads this exactly as written.", previous: "Previous", next: "Next", pages: "Pages", position: "Page {page} of {total}",
    results: "{count, plural, =0 {No results} one {# result} other {# results}}", assigned: "Assigned to you", back: "Back to the queue", files: "Files", openFile: "Open", notProvided: "Not provided",
    history: "History", internal: "Internal", confirm: "Confirm", system: "System",
  },
  home: { intro: "What is waiting, limited to the areas you can work in.", waiting: "{count} waiting", empty: "Nothing is waiting in your areas." },
  applications: {
    title: "Applications", answers: "Answers", checks: "Checks", checksIntro: "Every check has to be verified before approval.", under18: "Under 18", age: "{age} years old",
    start: "Start review", request: "Request information", requestTitle: "What do you need?", approve: "Approve", approveTitle: "Approve this application?",
    approveBody: "The member can then activate and pay for their membership. Approval alone does not open member features.", reject: "Reject", rejectTitle: "Reject this application?",
    verify: "Verify", rejectCheck: "Reject", rejectCheckTitle: "Reject this check?", listing: "Agency listing", newListing: "Create a new listing", listingHelp: "Link an unclaimed listing if it is the same agency.",
    guardian: "Guardian", noGuardian: "No guardian has been invited yet.", birthChanged: "The date of birth changed since the previous version.",
    ownApplication: "This is your own application, so someone else has to review it.", decidedReason: "Reason given", verificationNeeded: "Checks are decided by a verification reviewer.",
  },
  verification: { title: "Guardian checks", intro: "Confirm the guardian’s identity and their legal authority over the named person.", guardianOf: "Guardian of", open: "Documents" },
  claims: {
    title: "Agency claims", intro: "Check that the business exists and that the person may act for it.", agency: "Listing", person: "Claimed by", position: "Position", statement: "Statement",
    approve: "Approve claim", reject: "Reject claim", rejectTitle: "Reject this claim?",
  },
  agencies: {
    title: "Agencies", new: "Add a listing", edit: "Correct listing", intro: "Corrections are recorded in the audit log with your reason.", name: "Name", kind: "Type", country: "Country", city: "City",
    description: "Description", website: "Website", markets: "Markets", listed: "Show in the public directory", founder: "Belongs to VÈLISHE or one of its partners", founderHelp: "Adds the conflict-of-interest notice to the profile.",
    booking: "Booking arrangements have been checked", save: "Save listing", saved: "Listing saved", hidden: "Hidden", visible: "Listed", representatives: "Representatives", noRepresentatives: "Nobody has claimed this listing.",
    legal: "Private details", legalName: "Registered name", registration: "Registration number", email: "Business email", phone: "Business phone", reasonHelp: "Why this listing is added or changed.",
  },
  models: {
    title: "Models", intro: "Every model profile, including hidden profiles and suspended owners. The stored city and review counts are always shown here.",
    name: "Professional name", place: "Place", visibility: "Visibility", account: "Account", work: "Verified work", reviews: "Reviews", created: "Created",
    suspended: "Suspended", active: "Active", visible: "Visible", hidden: "Hidden", verified: "Verified", notVerified: "Not verified",
    private: "Private", members: "Members", yes: "Yes",
  },
  photographers: {
    title: "Photographers", intro: "Every photographer profile, including hidden profiles and suspended owners. The portfolio address and relationships are always shown here.",
    name: "Professional name", place: "Place", portfolio: "Portfolio", visibility: "Visibility", account: "Account", relationship: "Relationship",
    hasRelationship: "Has verified", noRelationship: "None", created: "Created", suspended: "Suspended", active: "Active",
  },
  billing: {
    title: "Billing", intro: "Memberships as the payment provider reports them. This area has no access to reviews or moderation.", product: "Membership", period: "Period ends", sync: "Refresh", cancel: "Cancel at period end",
    cancelTitle: "Cancel at the end of the paid period?", cancelBody: "The member keeps access until then.", refund: "Refund and end", refundTitle: "Refund the latest payment in full?", refundBody: "The money goes back to the original card and access ends now. This cannot be undone.",
    ending: "Cancelled, still running", member: "Member",
    withdrawals: "Withdrawals to refund", withdrawalsIntro: "Received through the online withdrawal page. Refund the payment and end the membership within 14 days of the date received, then mark it handled.",
    noWithdrawals: "No withdrawals are waiting.", received: "Received", deadline: "Refund by", statement: "Statement", account: "Account", linked: "Linked to an account", notLinked: "No account found for this address",
    confirmation: "Confirmation", sent: "Sent", notSent: "Not sent", resend: "Send again", handled: "Mark handled", handledTitle: "Mark this withdrawal as handled?", handledBody: "Do this after the refund. Note what was refunded and which membership ended.",
  },
  relationships: {
    title: "Relationships and campaigns", intro: "Confirm that the work really happened. Ask for more evidence rather than guessing.", from: "Submitted by", as: "Acting as", target: "About", kind: "Kind of work", period: "Period", description: "Description",
    verify: "Verify", ask: "Ask for evidence", askTitle: "What is missing?", reject: "Reject", rejectTitle: "Reject this relationship?", campaigns: "Campaigns waiting for a check", noCampaigns: "No campaigns are waiting.",
    brand: "Brand", permission: "The member may name this brand publicly", verifyCampaign: "Confirm campaign", rejectCampaign: "Reject campaign", model: "Model",
  },
  moderation: {
    title: "Review moderation", intro: "Check rules and evidence, not whether you agree. Reviews are never edited by staff.", queue: "Reviews", agency: "About agencies", model: "About models", responses: "Replies waiting for a check", noResponses: "No replies are waiting.",
    about: "About", by: "Written by", flags: "Automatic signals", noFlags: "None", evidence: "Relationship evidence", relationship: "Relationship", approve: "Approve", approveTitle: "Approve this review?", approveBody: "The reviewed party gets the chance to reply first. If nobody can reply yet, it is published straight away.",
    reject: "Reject", rejectTitle: "Reject this review?", publish: "Publish now", restrict: "Hide temporarily", restrictTitle: "Hide this review for now?", restrictBody: "Use this only for a serious risk, such as private information. Criticism alone is not a reason.", restore: "Show again", replyUntil: "Reply window open until {date}", replyEnded: "Reply window ended {date}",
    publishReply: "Publish reply", rejectReply: "Reject reply", rejectReplyTitle: "Reject this reply?", review: "Review", scores: "Scores", history: "History", version: "Version {version}", earlier: "Earlier version",
    flag: { appearance: "Mentions appearance", personal: "Mentions private life", accusation: "Serious accusation", incentive: "Possible incentive", copied: "Text copied from another review", burst: "Several reviews within 48 hours", new_account: "Account younger than 7 days", possible_retaliation: "The other side reviewed this member recently" },
  },
  cases: {
    title: "Disputes and appeals", intro: "Decide on the rules and evidence. Every decision needs a rationale and a policy basis.", disputes: "Disputes", appeals: "Appeals", openedBy: "Opened by", start: "Start review", startTitle: "Start this case", hide: "Hide the review while the case is open", hideHelp: "Only for a serious risk. Criticism is not hidden just because it is disputed.",
    decide: "Decide", decideTitle: "Decide this dispute", outcome: "Outcome", rationale: "Rationale", rationaleHelp: "Both sides read this.", basis: "Policy basis", appealDecide: "Decide appeal", appealOutcome: "Appeal outcome", newOutcome: "New outcome for the review", evidence: "Evidence", noEvidence: "No evidence was added.", yours: "You decided the dispute, so someone else has to take the appeal.", statement: "Statement", grounds: "Grounds", review: "The review", none: "No cases are open.",
  },
  abuse: { title: "Abuse reports", intro: "Reports from members. The reporter is not shown to the person they reported.", subject: "About", category: "Problem", details: "Details", reporter: "Reported by", close: "Close report", closeTitle: "Close this report", resolution: "What was done", openSubject: "Open",
    subjects: { agency: "Agency profile", agency_review: "Agency review", model: "Model profile", model_review: "Model review" } },
};
export default admin;
