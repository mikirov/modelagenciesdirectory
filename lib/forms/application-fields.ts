import "server-only";
import { getLocale, getTranslations } from "next-intl/server";
import type { FieldSpec, UploadedFile } from "@/components/form/types";
import { ADULT_AGE, MARKETS, type MemberRole } from "@/lib/domain/constants";
import { countryOptions } from "@/lib/domain/countries";

export async function applicationFields(
  role: MemberRole,
  saved: { answers: Record<string, unknown>; dateOfBirth: string | null; existingAgencyId: string | null; profileImageFileId: string | null },
  attached: Array<UploadedFile & { purpose: string }>,
  listings: Array<{ id: string; name: string; city: string }>,
  /** The youngest age that may apply with a guardian. null while registration under 18 is closed. */
  minimumAge: number | null,
): Promise<FieldSpec[]> {
  const [t, labels, problems, locale] = await Promise.all([getTranslations("apply.form"), getTranslations("labels"), getTranslations("errors"), getLocale()]);
  const countries = countryOptions(locale);
  const files = (purpose: string) => attached.filter((file) => file.purpose === purpose).map(({ id, name, size }) => ({ id, name, size }));
  const business: FieldSpec = { name: "businessFiles", label: t("businessFiles"), help: t("businessFilesHelp"), type: "files", purpose: "business", required: true, defaultValue: files("business") };
  const proof = (label: string, help: string): FieldSpec => ({ name: "proofFiles", label, help, type: "files", purpose: "professional_proof", required: true, defaultValue: files("professional_proof") });
  const evidence = { title: t("evidence"), intro: t("evidenceIntro") };
  const url = (name: "portfolioUrl" | "instagramUrl" | "website", required: boolean, help?: string): FieldSpec => ({ name, label: t(name), type: "url", required, help });
  const draft = (name: string): string | null => {
    const value = saved.answers[name];
    return Array.isArray(value) && typeof value[0] === "string" ? value[0] : null;
  };
  const picture = (name: string, purpose: "profile_image" | "agency_logo", label: string, help: string): FieldSpec => {
    const id = saved.profileImageFileId ?? draft(name);
    return {
      name, label, help, type: "files", purpose, maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp",
      defaultValue: id ? [{ id, name: label, size: 0 }] : [],
    };
  };

  const isModel = role === "freelance_model" || role === "represented_model";
  let fields: FieldSpec[];
  if (isModel) {
    const minor = { field: "dateOfBirth", under: ADULT_AGE };
    const answers = saved.answers;
    const answered = (name: string) => {
      const value = answers[name];
      return typeof value === "string" ? value : "";
    };
    const legacyName = answered("motherAgencyName");
    const legacyCountry = answered("motherAgencyCountry");
    const savedSource = answers.motherAgencySource === "existing" || answers.motherAgencySource === "new" ? answers.motherAgencySource : null;
    const source = savedSource ?? (legacyName || legacyCountry ? "new" : "");
    const savedAgencyId = answered("motherAgencyId");
    const savedNewName = answered("newAgencyName") || (source === "new" ? legacyName : "");
    const savedNewCountry = answered("newAgencyCountry") || (source === "new" ? legacyCountry : "");
        const savedLogo = answers.newAgencyLogo;
    const logoIds = Array.isArray(savedLogo) ? savedLogo.filter((item): item is string => typeof item === "string")
      : typeof savedLogo === "string" ? [savedLogo] : [];
    fields = [
      { name: "professionalName", label: t("professionalName"), help: t("professionalNameHelp"), required: true, maxLength: 120, section: { title: t("you") } },
      picture("profileImage", "profile_image", t("profileImage"), t("profileImageHelp")),
      { name: "dateOfBirth", label: t("dateOfBirth"), help: t("dateOfBirthHelp"), type: "date", required: true, tooYoung: minimumAge === null ? { under: ADULT_AGE, message: problems("minors_closed") } : { under: minimumAge, message: problems("below_minimum_age") } },
      { name: "country", label: t("country"), type: "select", options: countries, required: true, half: true },
      { name: "city", label: t("city"), required: true, half: true, maxLength: 80 },
      ...(minimumAge === null ? [] : [
        { name: "guardianName", label: t("guardianName"), required: true, showWhen: minor, section: { title: t("guardian"), intro: t("guardianIntro") } },
        { name: "guardianEmail", label: t("guardianEmail"), help: t("guardianEmailHelp"), type: "email", required: true, showWhen: minor, half: true },
        { name: "guardianRelationship", label: t("guardianRelationship"), help: t("guardianRelationshipHelp"), required: true, showWhen: minor, half: true },
      ] satisfies FieldSpec[]),
      { ...url("portfolioUrl", true, t("portfolioHelp")), section: { title: t("work") } },
      url("instagramUrl", false),
      { name: "experience", label: t("experienceModel"), help: t("experienceModelHelp"), type: "textarea", required: true, maxLength: 2000 },
      ...(role === "represented_model"
        ? ([
            {
              name: "motherAgencySource", label: t("motherAgencySource"), type: "radio", required: true,
              section: { title: t("motherAgency"), intro: t("motherAgencyIntro") },
              options: [
                { value: "existing", label: t("motherAgencySourceExisting"), help: t("motherAgencySourceExistingHelp") },
                { value: "new", label: t("motherAgencySourceNew"), help: t("motherAgencySourceNewHelp") },
              ],
              defaultValue: source || undefined,
            },
            {
              name: "motherAgencyId", label: t("motherAgencyId"), help: listings.length ? t("motherAgencyIdHelp") : t("noListedAgencies"),
              type: "select", required: true, showWhen: { field: "motherAgencySource", in: ["existing"] },
              options: listings.map((item) => ({ value: item.id, label: `${item.name}, ${item.city}` })),
              defaultValue: savedAgencyId && listings.some((item) => item.id === savedAgencyId) ? savedAgencyId : "",
            },
            {
              name: "newAgencyName", label: t("newAgencyName"), required: true, maxLength: 120,
              showWhen: { field: "motherAgencySource", in: ["new"] }, defaultValue: savedNewName,
            },
            {
              name: "newAgencyCountry", label: t("newAgencyCountry"), type: "select", options: countries, required: true, half: true,
              showWhen: { field: "motherAgencySource", in: ["new"] }, defaultValue: savedNewCountry,
            },
            {
              name: "newAgencyCity", label: t("newAgencyCity"), required: true, half: true, maxLength: 80,
              showWhen: { field: "motherAgencySource", in: ["new"] }, defaultValue: answered("newAgencyCity"),
            },
            {
              name: "newAgencyWebsite", label: t("newAgencyWebsite"), type: "url", half: true,
              showWhen: { field: "motherAgencySource", in: ["new"] }, defaultValue: answered("newAgencyWebsite"),
            },
            {
              name: "newAgencyInstagram", label: t("newAgencyInstagram"), type: "url", half: true,
              showWhen: { field: "motherAgencySource", in: ["new"] }, defaultValue: answered("newAgencyInstagram"),
            },
            {
              name: "newAgencyLogo", label: t("newAgencyLogo"), help: t("newAgencyLogoHelp"), type: "files", purpose: "agency_logo",
              maxFiles: 1, accept: ".jpg,.jpeg,.png,.webp", showWhen: { field: "motherAgencySource", in: ["new"] },
              defaultValue: logoIds.map((id) => ({ id, name: t("newAgencyLogo"), size: 0 })),
            },
            { name: "representedSince", label: t("representedSince"), type: "date", required: true, half: true },
            { ...proof(t("motherProof"), t("motherProofHelp")), section: evidence },
          ] satisfies FieldSpec[])
        : []),
    ];
  } else if (role === "photographer") {
    fields = [
      { name: "professionalName", label: t("professionalName"), help: t("professionalNameHelp"), required: true, maxLength: 120, section: { title: t("you") } },
      picture("profileImage", "profile_image", t("profileImage"), t("profileImageHelp")),
      { name: "country", label: t("country"), type: "select", options: countries, required: true, half: true },
      { name: "city", label: t("city"), required: true, half: true, maxLength: 80 },
      { ...url("portfolioUrl", true, t("portfolioHelp")), section: { title: t("work") } },
      url("instagramUrl", false),
      { name: "experience", label: t("experiencePhotographer"), type: "textarea", required: true, maxLength: 2000 },
      { ...proof(t("photographerProof"), t("photographerProofHelp")), section: evidence },
    ];
  } else if (role === "brand_client") {
    fields = [
      { name: "companyName", label: t("companyName"), required: true, maxLength: 120, section: { title: t("company") } },
      picture("profileImage", "profile_image", t("profileImage"), t("profileImageHelp")),
      { name: "legalName", label: t("legalName"), required: true, half: true, maxLength: 160 },
      { name: "registrationNumber", label: t("registrationNumber"), required: true, half: true, maxLength: 60 },
      { name: "country", label: t("businessCountry"), type: "select", options: countries, required: true, half: true },
      { ...url("website", true), half: true },
      { name: "representativeName", label: t("representativeName"), required: true, half: true, maxLength: 120 },
      { name: "position", label: t("position"), required: true, half: true, maxLength: 80 },
      { name: "experience", label: t("experienceBrand"), type: "textarea", required: true, maxLength: 2000 },
      { ...business, section: evidence },
      proof(t("brandProof"), t("brandProofHelp")),
    ];
  } else {
    fields = [
      ...(listings.length > 0
        ? [{ name: "existingAgencyId", label: t("existingAgency"), help: t("existingAgencyHelp"), type: "select", section: { title: t("agency") }, options: listings.map((item) => ({ value: item.id, label: `${item.name}, ${item.city}` })), defaultValue: saved.existingAgencyId ?? "" } satisfies FieldSpec]
        : []),
      { name: "agencyName", label: t("agencyName"), help: t("agencyNameHelp"), required: true, maxLength: 120, ...(listings.length > 0 ? {} : { section: { title: t("agency") } }) },
      picture("logo", "agency_logo", t("logo"), t("logoHelp")),
      { name: "legalName", label: t("legalName"), required: true, half: true, maxLength: 160 },
      { name: "registrationNumber", label: t("registrationNumber"), required: true, half: true, maxLength: 60 },
      { name: "country", label: t("businessCountry"), type: "select", options: countries, required: true, half: true },
      { name: "city", label: t("businessCity"), required: true, half: true, maxLength: 80 },
      url("website", true),
      { name: "contactEmail", label: t("contactEmail"), help: t("contactEmailHelp"), type: "email", required: true },
      { name: "contactPhone", label: t("contactPhone"), type: "tel", half: true },
      { name: "position", label: t("position"), required: true, half: true, maxLength: 80 },
      { name: "markets", label: t("markets"), type: "multiselect", required: true, options: MARKETS.map((value) => ({ value, label: labels(`job.${value}`) })) },
      { name: "description", label: t("description"), help: t("descriptionHelp"), type: "textarea", required: true, maxLength: 1500 },
      { ...business, section: evidence },
      proof(t("authorityProof"), t("authorityProofHelp")),
    ];
  }

  const values: Record<string, unknown> = { ...saved.answers, dateOfBirth: saved.dateOfBirth ?? undefined };
  return fields.map((field) => (field.type === "files" || field.defaultValue !== undefined || values[field.name] == null ? field : { ...field, defaultValue: values[field.name] }));
}
