const admin = {
  title: "Administration",
  nav: {
    label: "Administration", home: "Overview", queues: "Queues", records: "Records", platform: "Platform", back: "Back to my account",
    applications: "Applications", verification: "Guardian checks", claims: "Agency claims", relationships: "Relationships", reviews: "Review moderation",
    cases: "Disputes and appeals", reports: "Financial reports", abuse: "Abuse reports", support: "Support", privacy: "Data requests",
    agencies: "Agencies", users: "People", billing: "Billing", audit: "Audit log", policies: "Policies", settings: "Settings",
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
  billing: {
    title: "Billing", intro: "Memberships as the payment provider reports them. This area has no access to reviews or moderation.", product: "Membership", period: "Period ends", sync: "Refresh", cancel: "Cancel at period end",
    cancelTitle: "Cancel at the end of the paid period?", cancelBody: "The member keeps access until then.", refund: "Refund and end", refundTitle: "Refund the latest payment in full?", refundBody: "The money goes back to the original card and access ends now. This cannot be undone.",
    ending: "Cancelled, still running", member: "Member",
  },
};
export default admin;
