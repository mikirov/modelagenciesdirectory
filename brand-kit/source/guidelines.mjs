import { appIcon, colour, logo } from "./logo.mjs";
import { appIcons, icon, siteIcons, starPath } from "./icons.mjs";
import { page, photo } from "./shared.mjs";

const { obsidian, ivory, champagne, stone, taupe, white } = colour;
const deepGrey = "#6b6257", deepGold = "#7d6740", softDark = "#a0968a", goldDark = "#c4ac84";

const channel = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => sum + weight * channel(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255), 0);
export const contrast = (a, b) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};
const ratioText = (a, b) => `${(Math.floor(contrast(a, b) * 10) / 10).toFixed(1)}:1`;

const css = `
@page{size:1600px 900px;margin:0}
section{width:1600px;height:900px;padding:72px 80px 64px;position:relative;overflow:hidden;break-after:page;background:${ivory};display:grid;grid-template-columns:400px 1fr;column-gap:80px}
section:last-of-type{break-after:auto}
section.dark{background:${obsidian};color:${ivory}}
section>header h2{font-size:46px;margin-bottom:20px}
section>header p{font-size:17px;line-height:1.6;color:${deepGrey};margin-bottom:14px;max-width:23em}
.dark>header p,.dark .note{color:${softDark}}
.no{position:absolute;left:80px;bottom:40px;font-size:13px;color:${deepGrey};font-variant-numeric:tabular-nums}
.dark .no{color:${softDark}}
.note{font-size:15px;line-height:1.5;color:${deepGrey}}
b{font-weight:600}
.cells{display:grid;gap:24px;align-content:stretch}
figure{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0}
figcaption{font-size:15px;line-height:1.5}
figcaption b{display:block}
.tile{flex:1;display:grid;place-items:center;border-radius:10px;background:${white};box-shadow:inset 0 0 0 1px ${stone};min-height:0;overflow:hidden}
.tile.ob{background:${obsidian};box-shadow:none}
table{border-collapse:collapse;width:100%;font-size:16px;line-height:1.45}
th{text-align:left;font-weight:500;color:${deepGrey};padding:0 20px 12px 0;border-bottom:1px solid ${obsidian}}
td{padding:13px 20px 13px 0;border-bottom:1px solid ${stone};vertical-align:middle}
.num{font-variant-numeric:tabular-nums}`;

let count = 0;
const sheet = (title, intro, content, { dark = false } = {}) => {
  count += 1;
  const lines = [intro].flat().map((line) => `<p>${line}</p>`).join("");
  return `<section class="${dark ? "dark" : ""}"><header><h2 class="display">${title}</h2>${lines}</header>${content}<div class="no">${count + 1}</div></section>`;
};
const cells = (columns, items, rows = "") => `<div class="cells" style="grid-template-columns:${columns};${rows ? `grid-template-rows:${rows}` : ""}">${items.join("")}</div>`;
const sized = (svg, width) => `<div style="width:${width}px">${svg}</div>`;
const tile = (art, title, text, dark = false, style = "") => `<figure style="${style}"><div class="tile ${dark ? "ob" : ""}">${art}</div><figcaption><b>${title}</b>${text}</figcaption></figure>`;

const cover = () => `<section style="display:block;padding:0"><div style="position:absolute;left:72px;top:-150px;width:1960px">${logo("wordmark")}</div>
<div style="position:absolute;left:80px;right:80px;bottom:64px;display:flex;justify-content:space-between;align-items:flex-end"><h1 class="display" style="font-size:54px">Brand guidelines</h1><p style="font-size:17px;line-height:1.5;text-align:right">Model Agencies Directory<br>December 2026</p></div></section>`;

const idea = () => sheet("The idea", [
  "Modelling runs on trust between people who often meet for the first time, in a city far from home.",
  "MAD. exists so that this trust can rest on something documented.",
], `<div style="display:flex;flex-direction:column;justify-content:space-between"><p class="display" style="font-size:96px;max-width:9.6em">Transparency. Reputation. Accountability.</p>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:48px;font-size:17px;line-height:1.6">
<p><b>Say it plainly.</b> State what is known, who checked it and what happens next. No hype and no gossip.</p>
<p><b>Stay even-handed.</b> The same type, space and stars for every agency, model and client. Money never changes how anyone looks.</p>
<p><b>Leave room.</b> Quiet pages make serious information easier to trust. When in doubt, take something away.</p></div></div>`, { dark: true });

const suite = () => sheet("The logo", [
  "“MAD.” is always artwork, never typed. The full stop belongs to the name.",
  "Pick the version by the space you have. The founder line is part of the full, wide and portrait versions only.",
], cells("1.25fr 1fr 1fr", [
  tile(sized(logo("full"), 270), "Full", "Print, covers, first introductions", false, "grid-row:span 2"),
  tile(sized(logo("stacked"), 200), "Stacked", "When the founder line is stated elsewhere"),
  tile(sized(logo("portrait", ivory), 128), "Portrait", "Phone launch screens", true),
  tile(sized(logo("wide"), 214), "Wide", "Headers, footers, letterheads"),
  `<div class="cells" style="grid-template-columns:1fr 1fr;gap:16px">${tile(sized(logo("wordmark"), 88), "Wordmark", "App icon, avatar")}${tile(sized(logo("monogram", ivory), 50), "Monogram", "Browser tab", true)}</div>`,
], "1fr 1fr"));

const space = () => {
  const width = 560, height = width * (297.6 / 474), unit = width * (107.65 / 474) / 2;
  const minimum = [["Full", "full", 200, "40 mm"], ["Wide", "wide", 270, "50 mm"], ["Stacked", "stacked", 150, "30 mm"], ["Wordmark", "wordmark", 56, "12 mm"], ["Monogram", "monogram", 16, "4 mm"]];
  return sheet("Space and size", [
    "Keep half the height of the letter M clear on every side. Nothing else enters that space.",
    "Below the minimum width, move to a simpler version. The small lines close up before the letters do.",
  ], `<div style="display:grid;grid-template-rows:1fr auto;gap:40px"><div class="tile"><div style="padding:${unit}px;outline:1px solid ${champagne};position:relative"><div style="width:${width}px;height:${height}px;outline:1px dashed ${taupe}">${logo("full")}</div>
  ${[["left:0;top:50%", "½ M"], ["right:0;top:50%", "½ M"], ["left:50%;top:0", "½ M"], ["left:50%;bottom:0", "½ M"]].map(([at, label]) => `<span class="num" style="position:absolute;${at};${at.includes("50%;top") || at.includes("50%;bottom") ? `height:${unit}px;transform:translateX(-50%)` : `width:${unit}px;transform:translateY(-50%)`};display:grid;place-items:center;font-size:15px;color:${deepGold}">${label}</span>`).join("")}</div></div>
  <div style="display:grid;grid-template-columns:repeat(5,auto);justify-content:space-between;align-items:end">${minimum.map(([label, name, px, mm]) => `<div><div style="height:130px;display:flex;align-items:flex-end;margin-bottom:12px">${sized(logo(name), px)}</div><p style="font-size:15px;line-height:1.45"><b>${label}</b><br><span class="num">${px} px, ${mm}</span></p></div>`).join("")}</div></div>`);
};

const grounds = () => sheet("Logo colours", [
  "Obsidian on Ivory first. Ivory on Obsidian when the setting is dark.",
  "Use plain black or plain white only for one-colour jobs such as stamps, engraving and partner sheets. The gold rules then take the colour of the letters.",
], cells("1fr 1fr", [
  `<figure><div class="tile" style="background:${ivory}">${sized(logo("full"), 300)}</div><figcaption><b>Ink</b>On Ivory, White or Stone</figcaption></figure>`,
  tile(sized(logo("full", ivory), 300), "Ivory", "On Obsidian and dark photographs", true),
  `<figure><div class="tile" style="background:#fff">${sized(logo("full", "#000", { rule: "#000" }), 300)}</div><figcaption><b>Black</b>One-colour print</figcaption></figure>`,
  `<figure><div class="tile" style="background:#5d564e">${sized(logo("full", "#fff", { rule: "#fff" }), 300)}</div><figcaption><b>White</b>One-colour print on a dark material</figcaption></figure>`,
], "1fr 1fr"));

const misuse = () => {
  const word = (style = "", ink = obsidian) => `<div style="width:220px;${style}">${logo("wordmark", ink)}</div>`;
  const wrong = [
    [word("transform:scaleX(1.25)"), "Do not stretch or squeeze it."],
    [word("", champagne), "Do not set the letters in gold. They are too pale to read."],
    [`<span style="font:400 92px 'Bodoni Moda';letter-spacing:-.02em">MAD.</span>`, "Do not type the name in Bodoni Moda. The drawn letters join."],
    [`<div style="width:206px;overflow:hidden">${word()}</div>`, "Do not drop the full stop."],
    [word("filter:drop-shadow(0 10px 8px rgba(0,0,0,.45))"), "Do not add shadows, outlines or effects."],
    [`<div style="width:100%;height:100%;display:grid;place-items:center;background:url(${photo("casting-cards")}) 50% 45%/cover">${word("", ivory)}</div>`, "Do not place it over a face or a busy area."],
  ];
  return sheet("Leave it as drawn", "The logo only works if it looks the same everywhere. These are the mistakes that happen most.", cells("1fr 1fr 1fr", wrong.map(([art, text]) => tile(art, "", text)), "1fr 1fr"));
};

const icons = () => sheet("App icon", [
  "The wordmark on a plain ground, three quarters of the width. No tagline, no gold and no border.",
  "Below 48 pixels the wordmark is unreadable, so the browser tab shows the M.",
], `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:56px 48px;align-content:center">
${[["iPhone, light", { ground: ivory, ink: obsidian }], ["iPhone, dark", { ground: obsidian, ink: ivory }], ["iPhone, tinted", { ground: "#3a3a3a", ink: "#d8d8d8" }]].map(([label, options]) => `<div><div style="width:230px;height:230px;border-radius:52px;overflow:hidden;box-shadow:0 0 0 1px ${options.ground === ivory ? stone : "transparent"}">${appIcon({ ...options, share: 0.76 })}</div><p style="margin-top:16px;font-size:16px">${label}</p></div>`).join("")}
<div><div style="width:200px;height:200px;border-radius:50%;overflow:hidden;box-shadow:0 0 0 1px ${stone}">${appIcon({ ground: ivory, ink: obsidian, share: 0.66 })}</div><p style="margin-top:16px;font-size:16px">Android and social avatars</p></div>
<div><div style="display:flex;gap:20px;align-items:flex-end;height:200px">${[96, 48, 32, 16].map((size) => `<div style="width:${size}px">${appIcon({ ground: ivory, ink: obsidian, shape: "monogram", share: 0.7, radius: 220 })}</div>`).join("").replaceAll(`fill="${ivory}"/>`, `fill="${ivory}" stroke="${stone}" stroke-width="10"/>`)}</div><p style="margin-top:16px;font-size:16px">Browser tab</p></div></div>`);

const palette = () => sheet("Colour", [
  "Mostly Ivory and Obsidian. Champagne appears as a thin line, an outline or a star, and never as a field of colour.",
  "The proportions here are roughly the proportions on a page.",
], `<div style="display:grid;grid-template-columns:4.4fr 3fr 1.3fr 1.15fr 1.4fr;margin:-72px -80px -64px 0;height:900px">
${[["Ivory", ivory, obsidian, "Background"], ["Obsidian", obsidian, ivory, "Text, primary buttons, dark theme"], ["Stone", stone, obsidian, "Lines"], ["Taupe", taupe, obsidian, "Field borders"], ["Champagne", champagne, obsidian, "Rules and stars"]].map(([name, hex, ink, use]) => `<div style="background:${hex};color:${ink};padding:72px 0 64px 14px;${name === "Ivory" ? `box-shadow:inset 1px 0 ${stone}` : ""};display:flex;flex-direction:column;justify-content:space-between"><div style="font-size:16px;line-height:1.5"><b>${name}</b><br><span class="num">${hex.toUpperCase()}</span></div><p style="font-size:15px;line-height:1.5;max-width:11em">${use}</p></div>`).join("")}</div>`);

const codes = () => {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const cmyk = (hex) => {
    const [r, g, b] = rgb(hex).map((v) => v / 255), k = 1 - Math.max(r, g, b);
    return [r, g, b].map((v) => Math.round(((1 - v - k) / (1 - k)) * 100)).concat(Math.round(k * 100)).join(" ");
  };
  const rows = [["Obsidian", obsidian, "Text and dark surfaces"], ["Ivory", ivory, "Default background"], ["White", white, "Cards on Ivory"], ["Champagne", champagne, "Rules, outlines, rating stars"], ["Stone", stone, "Dividers, empty stars"], ["Taupe", taupe, "Borders of form fields"], ["Deep Grey", deepGrey, "Secondary text on light"], ["Deep Gold", deepGold, "Small gold text on light"], ["Soft Grey", softDark, "Secondary text on dark"], ["Soft Gold", goldDark, "Small gold text on dark"]];
  return sheet("Colour values", [
    "Deep Grey, Deep Gold and the two soft shades exist because Taupe and Champagne are too pale for small text.",
    "CMYK values are calculated starting points. Ask the printer for a proof, and match Champagne by eye.",
  ], `<table class="num" style="align-self:start"><tr><th>Colour</th><th>Hex</th><th>RGB</th><th>CMYK</th><th>Use</th></tr>${rows.map(([name, hex, use]) => `<tr><td style="padding:10px 20px 10px 0"><span style="display:inline-block;width:44px;height:44px;border-radius:7px;vertical-align:middle;margin-right:18px;background:${hex};box-shadow:inset 0 0 0 1px ${stone}"></span><b>${name}</b></td><td>${hex.toUpperCase()}</td><td>${rgb(hex).join(" ")}</td><td>${cmyk(hex)}</td><td>${use}</td></tr>`).join("")}</table>`);
};

const legible = () => {
  const sample = (text, ground, note) => {
    const pass = contrast(text, ground) >= 4.5;
    return `<tr><td style="width:300px"><span style="display:block;background:${ground};color:${text};border-radius:7px;padding:11px 16px;font-size:17px;box-shadow:inset 0 0 0 1px ${ground === obsidian ? obsidian : stone}">Every review is checked</span></td><td class="num">${ratioText(text, ground)}</td><td>${pass ? "Text of any size" : "Not for text"}</td><td>${note}</td></tr>`;
  };
  return sheet("Legible pairs", [
    "Text needs a contrast of at least 4.5 to 1. Check every new pair before it is used.",
    "Colour never carries a meaning alone. A score has its number beside it, and a status has its word.",
  ], `<table style="align-self:start"><tr><th>Pair</th><th>Contrast</th><th>Allowed for</th><th>Colours</th></tr>
  ${sample(obsidian, ivory, "Obsidian on Ivory")}${sample(deepGrey, ivory, "Deep Grey on Ivory")}${sample(deepGold, ivory, "Deep Gold on Ivory")}${sample(taupe, ivory, "Taupe on Ivory")}${sample(champagne, ivory, "Champagne on Ivory")}${sample(ivory, obsidian, "Ivory on Obsidian")}${sample(softDark, obsidian, "Soft Grey on Obsidian")}${sample(goldDark, obsidian, "Soft Gold on Obsidian")}</table>`);
};

const type = () => sheet("Typefaces", [
  "Bodoni Moda speaks. Inter explains.",
  "Both are free under the SIL Open Font License and are in the fonts folder. To install them on a computer or add them to Canva, get them from Google Fonts.",
], `<div style="display:grid;grid-template-rows:1.25fr 1fr;gap:44px"><div style="border-bottom:1px solid ${stone};display:flex;flex-direction:column;justify-content:space-between;padding-bottom:36px"><p class="display" style="font-size:112px">Know before you sign</p><p style="font-size:17px;line-height:1.6;max-width:44em"><b>Bodoni Moda Regular</b> for page titles, and <b>Medium</b> for headings. Sentence case. Keep the optical size low, at 30 for titles and 11 for headings, so the thin strokes survive on a phone. Nothing under 20 pixels.</p></div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:64px"><p style="font-size:30px;line-height:1.45">Someone checks who you are, and then checks what you say.</p><p style="font-size:17px;line-height:1.6"><b>Inter Regular, Medium and Semibold</b> for everything people read or use: body text, buttons, forms, tables and money. Figures are tabular, so amounts line up.<br><br><span class="num" style="font-size:22px">EUR 1,250.00<br>EUR 4,118.00</span></p></div></div>`);

const scale = () => {
  const rows = [["Page title", "display", 44, 34, "Bodoni Moda 400, 104%"], ["Heading", "heading", 26, 22, "Bodoni Moda 500, 118%"], ["Lead", "", 17, 17, "Inter 400, 170%"], ["Body", "", 16, 16, "Inter 400, 160%"], ["Button", "", 15, 16, "Inter 500, 125%"], ["Small", "", 14, 14, "Inter 400, 145%"], ["Label", "", 13, 13, "Inter 500, 145%"]];
  return sheet("Type scale", [
    "Seven sizes cover the site and the app. Lines stay under 75 characters.",
    "On phones, form fields are never smaller than 16, or iOS zooms the page.",
  ], `<table class="num" style="align-self:center"><tr><th>Style</th><th>Website</th><th>Phone</th><th>Setting</th></tr>${rows.map(([name, cls, web, phone, setting]) => `<tr><td class="${cls}" style="font-size:${web * 1.25}px;padding:18px 20px 18px 0;${name === "Button" || name === "Label" ? "font-weight:500" : ""}">${name}</td><td>${web}</td><td>${phone}</td><td>${setting}</td></tr>`).join("")}</table>`);
};

const rule = (word) => `<div style="display:flex;align-items:center;gap:28px;width:100%"><i style="flex:1;height:2px;background:linear-gradient(to right,${stone} 22%,${champagne} 22%)"></i><span style="font:italic 400 34px 'Bodoni Moda'">${word}</span><i style="flex:1;height:2px;background:linear-gradient(to left,${stone} 22%,${champagne} 22%)"></i></div>`;
const devices = () => sheet("Two devices", [
  "Both come from the logo. Use one at a time, at most once on a page or a post.",
  "Corners are 7 pixels on controls and 10 on cards. Surfaces are separated by a line, not by a shadow.",
], cells("1fr 1fr", [
  `<figure><div class="tile" style="position:relative;place-items:start;padding:48px"><p class="display" style="font-size:66px;max-width:6em;position:relative;z-index:1">Paying buys no reputation.</p><i style="position:absolute;width:320px;height:320px;border-radius:50%;background:${obsidian};right:-110px;bottom:-90px"></i></div><figcaption><b>The full stop</b>The point after MAD., enlarged and cut by the edge. For posts and covers that make one plain statement.</figcaption></figure>`,
  `<figure><div class="tile" style="padding:0 48px">${rule("by")}</div><figcaption><b>The broken rule</b>The gold line from the logo, opened by one or two words in Bodoni italic. For pauses inside a long page.</figcaption></figure>`,
]));

const drawnIcons = () => {
  const grid = (set) => Object.entries(set).map(([name, shapes]) => `<div style="display:flex;flex-direction:column;align-items:flex-start;gap:12px;font-size:14px">${icon(shapes, obsidian, 'width="46" height="46"')}${name[0].toUpperCase()}${name.slice(1)}</div>`).join("");
  const star = (part) => `<svg viewBox="0 0 24 24" width="44" height="44"><path d="${starPath}" fill="${stone}"/><path d="${starPath}" fill="${champagne}" style="clip-path:inset(0 ${100 - part * 100}% 0 0)"/></svg>`;
  return sheet("Icons and stars", [
    "Line icons on a 24 pixel grid, 1.6 thick, with round ends. A filled icon means “on”, such as a saved agency.",
    "Icons sit beside words. Hangers, silhouettes, hearts and likes are not part of MAD.",
  ], `<div style="display:flex;flex-direction:column;justify-content:space-between"><div style="display:grid;grid-template-columns:repeat(8,1fr);gap:52px 20px">${grid(siteIcons)}${grid(appIcons)}</div>
  <div style="border-top:1px solid ${stone};padding-top:36px;display:flex;gap:40px;align-items:center"><div style="display:flex;gap:8px">${[1, 1, 1, 0.8, 0].map(star).join("")}</div><span class="num" style="font-size:44px;font-weight:500">3.8</span><p class="note" style="max-width:32em">Ratings are Champagne on Stone, filled in part for part scores. The number is always beside them, and the same stars are used for everyone.</p></div></div>`);
};

const imagery = () => sheet("Photography", [
  "Warm black and white, one hard light, deep shadow. Show the work: the light, the card, the camera, the runway.",
  "Never crop to a body part, and never use a photograph to suggest that someone is rated on looks.",
  "Use a member’s photograph only on that member’s own profile. No recognisable person under 18 appears in marketing.",
], cells("1.3fr 1fr 1fr", [
  `<div style="border-radius:10px;overflow:hidden;grid-row:span 2;background:url(${photo("brand-tag")}) 50% 50%/cover"></div>`,
  `<div style="border-radius:10px;overflow:hidden;background:url(${photo("camera")}) 50% 60%/cover"></div>`,
  `<div style="border-radius:10px;overflow:hidden;background:url(${photo("runway")}) 50% 12%/cover"></div>`,
  `<div style="border-radius:10px;overflow:hidden;grid-column:span 2;background:url(${photo("casting-cards")}) 50% 52%/cover"></div>`,
], "1fr 1fr"), { dark: true });

const voice = () => {
  const rows = [
    ["Every application is read by a person.", "Join our exclusive community of top talent!"],
    ["You pay only after you are approved.", "Unlock premium access today."],
    ["That is a conflict of interest, and we would rather state it than have you find it.", "We are 100% independent and unbiased."],
    ["This file could not be read. Upload a PDF, JPG, PNG or WebP file.", "Oops! Something went wrong."],
    ["No saved agencies yet", "It’s looking a little empty in here"],
  ];
  return sheet("Voice", [
    "Calm, exact and fair. Write as a careful colleague who has checked the facts.",
    "Short sentences, plain verbs, sentence case. No exclamation marks and no emoji. Describe the work, not the person.",
    "Always write MAD. with its full stop, and VÈLISHE with a grave accent.",
  ], `<table style="align-self:center;font-size:19px;table-layout:fixed"><tr><th>We write</th><th>We do not write</th></tr>${rows.map(([yes, no]) => `<tr><td style="padding:21px 40px 21px 0;font-weight:500">${yes}</td><td style="color:${deepGrey}">${no}</td></tr>`).join("")}</table>`);
};

const phone = (ground, ink, content) => `<div style="zoom:.88;width:290px;height:628px;border-radius:44px;background:${ground};color:${ink};box-shadow:0 0 0 9px #1d1b19;overflow:hidden;position:relative">${content}</div>`;
const inUse = () => sheet("In use", [
  "One logo, one statement or one task at a time.",
  "The launch screen is the portrait logo alone. If loading takes longer than a second, a gold bar runs under it.",
], `<div style="display:grid;grid-template-columns:auto auto 1fr;gap:40px;align-items:center">
${phone(ivory, obsidian, `<div style="position:absolute;inset:0;display:grid;place-items:center">${sized(logo("portrait"), 178)}</div><div style="position:absolute;left:60px;right:60px;bottom:88px;height:4px;border-radius:4px;background:${stone}"><i style="display:block;width:50%;height:4px;border-radius:4px;background:${champagne}"></i></div>`)}
${phone(obsidian, ivory, `<div style="position:absolute;inset:0;display:grid;place-items:center">${sized(logo("portrait", ivory), 178)}</div>`)}
<div style="display:grid;gap:36px;justify-items:start"><div style="width:340px;height:220px;background:${obsidian};border-radius:4px;display:grid;place-items:center">${sized(logo("stacked", ivory), 204)}</div>
<div style="width:340px;height:220px;background:${white};box-shadow:inset 0 0 0 1px ${stone};border-radius:4px;padding:32px;display:flex;flex-direction:column;justify-content:space-between"><div><p class="heading" style="font-size:24px">Your name</p><p style="font-size:13px;margin-top:4px">Your role</p></div><div style="display:flex;justify-content:space-between;align-items:flex-end;font-size:11px;line-height:1.55"><span>name@modelagenciesdirectory.com<br>modelagenciesdirectory.com</span>${sized(logo("wordmark"), 58)}</div></div></div></div>`);

const files = () => sheet("What is in the kit", "Take files from the kit rather than from a screenshot or the website.", `<table style="align-self:center;font-size:18px"><tr><th>Folder</th><th>Contents</th><th>For</th></tr>
${[["logos", "Six versions in ink, ivory, black and white, as SVG, PNG and PDF", "SVG for screens, PDF for print, PNG for documents"], ["app-icons", "iOS, Android and web icons", "App stores and browsers"], ["splash", "Launch screens, light and dark", "Phones"], ["social", "Avatars, covers, posts and stories", "Instagram, LinkedIn, X and Facebook"], ["stationery", "Business card, letterhead and email signature", "Print and email"], ["icons", "24 line icons", "Website and app"], ["photography", "The four campaign photographs", "Website and posts"], ["fonts", "Bodoni Moda and Inter, with licences", "Website and app"], ["tokens", "Colours, type, spacing and corners as JSON and CSS", "Developers"]].map(([folder, contents, use]) => `<tr><td><b>${folder}</b></td><td>${contents}</td><td>${use}</td></tr>`).join("")}</table>`);

export const guidelines = () => {
  count = 0;
  return page([cover, idea, suite, space, grounds, misuse, icons, palette, codes, legible, type, scale, devices, drawnIcons, imagery, voice, inUse, files].map((make) => make()).join(""), css);
};
