# Counsel review and publication checklist

Complete this checklist for each policy version. Keep the completed record with the release or in git.

## Counsel review

- [ ] Policy slug and version recorded.
- [ ] Reviewer name and firm recorded.
- [ ] Date of review recorded.
- [ ] The text is compared with `record-of-processing.md`, `lawful-bases.md` and `retention-schedule.md`.
- [ ] Every open item in `decision-log.md` that affects this policy is decided or removed from the public text.
- [ ] Article 6 bases and Article 9 conditions are confirmed where the policy asserts them.
- [ ] Transfers, retention, liability, governing law and forum are confirmed.
- [ ] The public contact is `SUPPORT_EMAIL`.
- [ ] No square-bracket placeholder, unresolved undecided note, compliance claim or unqualified audit claim remains.
- [ ] The policy does not promise database role revocation unless that product change has shipped.
- [ ] The policy describes automatic refusal of contact details and appearance comments accurately.
- [ ] The cookie policy matches the cookies the site actually sets.
- [ ] The VAT wording states that consumer prices are shown VAT included, pending the accountant's confirmation of the VAT registration type.

## Publication

- [ ] A draft is created in Admin > Policies.
- [ ] The draft body matches the reviewed text exactly.
- [ ] A staff member publishes it with `legallyReviewed` true only after counsel approval.
- [ ] The reason for publication is recorded.
- [ ] The previous version remains available in the history.
- [ ] The changed policy is added to the release notes.

## Product dependencies

- [ ] Role revocation at membership end has shipped, or the policy describes current behaviour.
- [ ] Any new cookie or processor is reflected in the code, the public policy and the internal pack.
- [ ] Any change to retention has a matching job or a recorded manual process.
- [ ] Any change to under-18 processing has an approved DPIA and a tested guardian process.

## Indexing

- [ ] `legallyReviewed` is true before the page is indexable.
- [ ] The sitemap picks up the policy only after publication and review.
- [ ] A draft or unreviewed version stays out of search engines.

## Record keeping

- [ ] The review record is stored with the version.
- [ ] `decision-log.md` is updated with every decision.
- [ ] The internal pack is updated in the same change set as the public text.
- [ ] The release is recorded in git.
