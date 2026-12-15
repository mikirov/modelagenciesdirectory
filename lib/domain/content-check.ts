/**
 * Automatic checks on review text. They stop clear breaches early and point
 * moderators to the rest. They never publish or reject anything alone.
 */
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]{2,}/;
const PHONE = /(?:\+|00)\d[\d\s().-]{7,}\d|\b\d{3}[\s.-]\d{3}[\s.-]\d{3,4}\b/;

/** Words that only describe looks, body or origin. Kept narrow: "body of work" is fine. */
const APPEARANCE = /\b(?:attractive|unattractive|ugly|beautiful|gorgeous|pretty face|hot body|sexy|overweight|underweight|skinny|obese|fat|too thin|weight (?:gain|loss)|gained weight|lost weight|body (?:shape|type|measurements)|bust|hip size|waist size|bra size|breasts?|ethnicity|skin colou?r|too old|looks? (?:old|young|tired)|facial features|plastic surgery)\b/i;
/** Could be about the person rather than the work, so a moderator should look. */
const PERSONAL = /\b(?:boyfriend|girlfriend|husband|wife|pregnan\w*|religio\w*|sexual\w*|drugs?|alcohol|drunk|diet|illness|mental health|private life|dating|nationality|accent)\b/i;
const ACCUSATION = /\b(?:criminal|fraud\w*|scam\w*|thief|thieves|stole|stolen|illegal|traffick\w*|abus\w*|assault\w*|rape\w*)\b/i;
const INCENTIVE = /\b(?:discount|in exchange for|paid me to|asked me to write|free (?:shoot|placement) for)\b/i;

export const hasContactDetails = (text: string) => EMAIL.test(text) || PHONE.test(text);
export const mentionsAppearance = (text: string) => APPEARANCE.test(text);

export function contentFlags(text: string): string[] {
  const flags: string[] = [];
  if (APPEARANCE.test(text)) flags.push("appearance");
  if (PERSONAL.test(text)) flags.push("personal");
  if (ACCUSATION.test(text)) flags.push("accusation");
  if (INCENTIVE.test(text)) flags.push("incentive");
  return flags;
}

/** Ignores case, punctuation and spacing, so small edits do not hide a copied review. */
export const normalise = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
