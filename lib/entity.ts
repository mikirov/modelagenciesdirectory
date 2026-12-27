export const entity = {
  legalName: "Velishe Model Management EOOD",
  registeredName: "Велиш Модел Мениджмънт",
  uic: "208665737",
  /** Fill in if the company is registered for VAT (usually "BG" followed by the UIC). Shown in the terms when set. */
  vatNumber: "BG208665737" as string,
  street: "Nikola Mushanov 7, bl. 7, ent. b, fl. 4, ap. 24",
  postalCode: "1330",
  city: "Sofia",
  country: "Bulgaria",
  countryCode: "BG",
  email: "support@modelagenciesdirectory.com",
  agencyEmail: "models@velishemodelmanagement.com",
  phone: "+359 88 5835499",
  registryUrl: "https://portal.registryagency.bg/CR/en/Reports/ActiveConditionTabResult?uic=208665737",
  agencyUrl: "https://www.velishemodelmanagement.com",
} as const;

export const entityAddress = `${entity.street}, ${entity.postalCode} ${entity.city}, ${entity.country}`;
