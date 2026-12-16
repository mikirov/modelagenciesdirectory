# Campaign description — design

Date: 2026-12-16
Status: approved
Workstream: model profile, campaign records

## Intent

Each campaign or booking record carries a title, a brand, a category, a year and an evidence file. It has no free text saying what the work was. Add one optional plain-text description, written by the model when adding the record, shown with the verified campaign on the model's profile, and shown to reviewers in Relationships → Campaigns.

## Why now

- Reviewers see a title and a file but no explanation of the booking.
- Verified campaigns read as a bare list on the profile; a sentence or two makes the credit meaningful.
- The member already explains the work elsewhere (profile experience, relationship descriptions); campaign records are the one place without it.

## Goals

1. `campaign_records.description` text, not null, default "", at most 1000 characters in the input.
2. `POST /models/me/campaigns` accepts an optional `description` and stores it.
3. The “Add work” form in `/app/profile` gets an optional textarea, labelled as a description of the work.
4. `provenCampaigns` selects the description; the public model profile shows it under the campaign line, only for verified campaigns, as pre-line text.
5. The reviewer's Campaigns tab shows the description above the evidence.
6. The data export's campaign selection includes it.

## Non-goals

- Editing an existing campaign. Records are still added and removed, and a change means a new record.
- Changing moderation, the brand-name permission rule or the required evidence.
- Showing the description on anything other than a verified campaign.
- Making the field required.
- Rich text, markdown rendering or links inside the description.

## Anti-goals

- Rendering user text as HTML.
- Showing a description attached to a rejected or pending campaign.
- Making campaigns harder to submit by requiring more than evidence.

## Constraints

- Erasure already deletes campaign records with the model profile, so the new column needs no erasure change.
- The profile page renders inside a server component; plain text with `whitespace-pre-line` is enough.
- Copy lives in `messages/en/profile.ts`; the builder may rename the label.
- The existing evidence file stays required.

## Approaches considered

- **Add a column to `campaign_records` (chosen).** One field, one migration, same lifecycle as the record.
- Reuse the existing `reason` column, which holds a reviewer's rejection reason. Wrong meaning and would overwrite moderation notes. Rejected.
- A separate notes table. Overkill for one line of text. Rejected.

## The how

1. Schema: `description: text("description").notNull().default("")`; migration generated and committed.
2. Input: `description: f.optionalText(1000)` on the create operation; insert it with the rest.
3. Form: one textarea after the title, optional, `maxLength: 1000`, help text explaining it is shown with the verified work.
4. Profile: include `description` in `provenCampaigns`; render it under the campaign summary when non-empty.
5. Admin: the campaign panel in `/admin/relationships?view=campaigns` shows the description.
6. Export: add `campaignRecords.description` to `campaignsOf`.

## Tests

- Create a campaign with a description and one without; both are created and only the first returns text.
- A verified campaign shows the description on the model profile; a pending one is not listed.
- The export includes the description.
- Existing campaign tests keep passing.

## What is left to the builder

- Exact label, help text and placement of the field.
- Whether the public profile shows it in the same line or a second line.
