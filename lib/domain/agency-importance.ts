import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { agencyProfiles } from "@/lib/db/schema";

type NamesByCountry = Record<string, string[]>;

export const INTERNATIONAL: NamesByCountry = {
  FR: ["Elite Model Management Paris", "Ford Models Paris", "IMG Models Paris", "Marilyn Agency", "Metropolitan Models", "Oui Management", "Premium Models", "Select Model Management Paris", "Silent Models", "Success Models", "Supreme Management Paris", "The Claw", "Viva Model Management", "Women Management Paris"],
  IT: ["Brave Model Management", "D'management Group", "Elite Model Management Milano", "Fashion Model Management", "IMG Models Milano", "Independent Model Management", "Next Milano", "Select Model Management Milano", "Why Not Models", "Women Management Milano"],
  GB: ["Elite Model Management London", "Established Models", "IMG Models London", "Kate Moss Agency", "Linden Staub", "MiLK Management", "Models 1", "Next London", "Premier Model Management", "PRM Agency", "Select Model Management London", "Storm Management", "The Hive Management", "The Squad Management", "VIVA London", "W Model Management", "Wilhelmina London"],
  US: ["DNA Model Management", "Elite Model Management", "Ford Models", "Ford Models Los Angeles", "Ford Models Miami", "Heroes Model Management", "IMG Models", "IMG Models Los Angeles", "Marilyn New York", "Muse Management", "New York Model Management", "Next Management", "Next Los Angeles", "Next Miami", "ONE Management", "Select Model Management Los Angeles", "Select Model Management Miami", "Storm Los Angeles", "The Lions", "The Society Management", "Wilhelmina", "Wilhelmina Los Angeles", "Wilhelmina Miami", "Women Management LA", "Women Management New York"],
  ES: ["Elite Barcelona", "Elite Madrid", "Next Madrid", "Sight Management Studio", "Traffic Models", "Two Management Barcelona", "Uno Models", "View Management"],
  DE: ["Iconic Management", "Louisa Models", "M4 Models", "Mega Model Agency", "Model Management", "Viva Models Berlin"],
  NL: ["Elite Amsterdam", "Micha Models", "Platform Agency", "The Movement Models", "Ulla Models"],
  DK: ["Elite Copenhagen", "Le Management", "Unique Models"],
  SE: ["MIKAs", "Select Model Management Stockholm", "Stockholmsgruppen"],
  AU: ["Chadwick Models", "Chic Management", "IMG Models Australia", "Priscillas Model Management", "Vivien's Model Management"],
  HK: ["Elite Hong Kong"],
  JP: ["Bravo Models", "Donna Models", "Satoru Japan"],
  KR: ["ESteem Models", "YG KPLUS"],
};

export const ESTABLISHED: NamesByCountry = {
  FR: ["16Paris", "Bananas Models", "City Models", "Crystal Models", "Karin Models", "Men Model MGMT", "New Madison", "Rock Men", "The Face Paris", "VIP Models"],
  IT: ["Boom Models Agency", "Fabbrica Milano Management", "Main Models", "Special Management", "The Lab Models", "Wave Management"],
  GB: ["Anti-Agency", "Body London", "Boss Model Management", "Bookings Models", "Crumb Agency", "Hired Hands Models", "Named Models", "Nevs Models", "Profile Models", "Ugly Models", "Zebedee Talent"],
  US: ["Click Model Management", "Community New York", "DT Model Management", "Freedom Models", "Freedom Models LA", "Freedom Models Miami", "Fusion Models", "JAG Models", "LA Models", "Major Model Management", "MMG New York", "Natural Model Management", "Nous Model Management", "Otto Models", "Photogenics", "Q Management", "Que Management", "Soul Artist Management", "State Management", "State Management LA", "The Identity Models", "The Industry Model Management", "The Industry LA", "The Industry Miami", "The Source Models", "Two Management", "Two Management Los Angeles", "Vision Los Angeles", "We Speak Model Management"],
  ES: ["Blow Models", "Francina Management", "Mad Models", "Trend Model Management"],
  DE: ["A Management", "East West Models", "Izaio", "Kult Model Agency", "Le Management", "Most Wanted Models", "Munich Models", "Nest Model Management", "Okay Models", "PARS Management", "PS Models", "Seeds Management", "Tune Models"],
  NL: ["De Boekers", "Euromodel", "MaxMen Models", "Republic Men", "Touché Models", "VDM Model Management"],
  DK: ["2pm Model Management"],
  SE: ["Kult Stockholm", "Le Management Stockholm", "Modellink"],
  CH: ["Fotogen Models", "Metro Models", "Most Wanted Models Swiss", "Scout Model Agency", "Visage International"],
  AT: ["Addicted to Models", "Body and Soul Vienna", "Stella Models", "Tempo Modelmanagement", "Wiener Models"],
  PL: ["AS Management", "Avant Models", "Division Model Management", "Mango Models", "Model Plus", "Rebel Models", "Selective Management", "Specto Models", "Uncover Models"],
  RU: ["Modus Vivendis", "Renessans Models"],
  RS: ["Agency SNOB", "Sigma Model Management", "TRICK Model Management"],
  BG: ["Ivet Fashion"],
  TR: ["Flash Model", "Ice Model Management", "Respect Models"],
  AE: ["Bareface", "Diva Dubai", "MMG Models"],
  ZA: ["Boss Models", "Fusion Models", "Ice Models", "My Friend Ned", "Outlaws Model Management", "The Circle Model Management"],
  AU: ["Giant Management", "Kult Australia", "Que Models"],
  SG: ["Ave Model Management", "Basic Models Management", "Phantom Models", "Upfront Models"],
  CN: ["Esee Model Management", "Focus Models", "M2 Model Management"],
  HK: ["Model Genesis", "Model One", "Starz People"],
  JP: ["Acqua Models", "Exiles Hype", "Free Wave", "Image Tokyo", "Tateoka Office", "Wizard Models"],
  KR: ["AL Models", "Gost Agency", "Morph Management"],
  TH: ["Red Modelling"],
};

export const OUTSIDE_FASHION: NamesByCountry = {
  FR: ["Agence Frimousse"],
  GB: ["Kids London"],
  AU: ["Bubblegum", "Munchkins Talent Representation"],
  ES: ["404 Talents", "Delphoss", "Fashion Face"],
  ZA: ["33 and Me Talent Agency Johannesburg", "Bambini Casting and Model Agency", "Blaze Talent", "Celebrities Casting and Modelling Agency", "Chrome Talent Agent", "Eighteen Entertainment", "Frimousse The Kids Agency", "Gaenor Artist Management", "Kids Inc Casting and Model Agency", "Original Cape Talent", "Zenobia Artist Management"],
};

const FASHION_CAPITALS = ["Paris", "Milan", "New York", "London"];

const isAmong = (groups: NamesByCountry): SQL =>
  sql`(${agencyProfiles.country} || ':' || ${agencyProfiles.name}) in (${sql.join(Object.entries(groups).flatMap(([country, names]) => names.map((name) => sql`${`${country}:${name}`}`)), sql`, `)})`;

export const byImportance: SQL[] = [
  sql`case when ${isAmong(INTERNATIONAL)} then 1 when ${isAmong(ESTABLISHED)} then 2 when ${isAmong(OUTSIDE_FASHION)} then 4 else 3 end`,
  sql`case when ${agencyProfiles.city} in (${sql.join(FASHION_CAPITALS.map((city) => sql`${city}`), sql`, `)}) then 0 else 1 end`,
];
