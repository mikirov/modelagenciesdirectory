import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { appIcon, colour, layoutNames, logo, ratio } from "./logo.mjs";
import { appIcons, icon, siteIcons } from "./icons.mjs";
import { page, photo } from "./shared.mjs";
import { guidelines } from "./guidelines.mjs";
import "./tokens.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const save = (path, content) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};
const { obsidian, ivory, champagne } = colour;

const browser = await chromium.launch();
const tab = await browser.newPage();

async function png(path, html, width, height, transparent = false) {
  await tab.setViewportSize({ width, height });
  await tab.setContent(html);
  await tab.evaluate(() => document.fonts.ready);
  save(path, await tab.screenshot({ omitBackground: transparent }));
}

async function pdf(path, html, width, height) {
  await tab.setContent(html);
  await tab.evaluate(() => document.fonts.ready);
  save(path, await tab.pdf({ width, height, printBackground: true }));
}

const bare = (svg) => `<!doctype html><style>*{margin:0}html,body{background:transparent}svg{display:block;width:100vw;height:auto}</style>${svg}`;

const inks = { ink: [obsidian, champagne], ivory: [ivory, champagne], black: ["#000000", "#000000"], white: ["#ffffff", "#ffffff"] };
for (const name of layoutNames) {
  const width = name === "monogram" ? 1024 : 2400;
  for (const [ink, [letters, rule]] of Object.entries(inks)) {
    const svg = logo(name, letters, { rule });
    save(`logos/${name}/mad-${name}-${ink}.svg`, `${svg}\n`);
    await png(`logos/${name}/mad-${name}-${ink}.png`, bare(svg), width, Math.ceil(width / ratio(name)), true);
  }
  const mm = name === "monogram" ? 40 : 120;
  for (const ink of ["ink", "black"]) {
    await pdf(`logos/${name}/mad-${name}-${ink}.pdf`, bare(logo(name, inks[ink][0], { rule: inks[ink][1] })), `${mm}mm`, `${mm / ratio(name) + 0.2}mm`);
  }
}

const square = async (path, options, size, transparent = false) => png(path, bare(appIcon(options)), size, size, transparent);
await square("app-icons/ios/icon-light-1024.png", { ground: ivory, ink: obsidian, share: 0.76 }, 1024);
await square("app-icons/ios/icon-dark-1024.png", { ground: obsidian, ink: ivory, share: 0.76 }, 1024);
await square("app-icons/ios/icon-tinted-1024.png", { ground: "#000000", ink: "#ffffff", share: 0.76 }, 1024);
await square("app-icons/android/adaptive-foreground-432.png", { ink: obsidian, share: 0.56 }, 432, true);
await square("app-icons/android/adaptive-monochrome-432.png", { ink: "#000000", share: 0.56 }, 432, true);
save("app-icons/android/adaptive-foreground.svg", appIcon({ ink: obsidian, share: 0.56, size: 108 }));
save("app-icons/android/adaptive-monochrome.svg", appIcon({ ink: "#000000", share: 0.56, size: 108 }));
save("app-icons/android/ic_launcher_background.xml", `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${ivory.toUpperCase()}</color>\n</resources>\n`);
await square("app-icons/android/play-store-512.png", { ground: ivory, ink: obsidian, share: 0.72 }, 512);
await square("app-icons/android/notification-96.png", { ink: "#ffffff", shape: "monogram", share: 0.8 }, 96, true);
for (const [name, ground, ink] of [["light", ivory, obsidian], ["dark", obsidian, ivory]]) {
  const small = { ground, ink, shape: "monogram", share: 0.7, radius: 220 };
  save(`app-icons/web/favicon-${name}.svg`, appIcon(small));
  for (const size of [32, 48]) await square(`app-icons/web/favicon-${name}-${size}.png`, small, size, true);
}
await square("app-icons/web/apple-touch-icon-180.png", { ground: ivory, ink: obsidian, share: 0.76 }, 180);
await square("app-icons/web/icon-192.png", { ground: ivory, ink: obsidian, share: 0.76 }, 192);
await square("app-icons/web/icon-512.png", { ground: ivory, ink: obsidian, share: 0.76 }, 512);
await square("app-icons/web/icon-maskable-512.png", { ground: ivory, ink: obsidian, share: 0.62 }, 512);

const modes = [["light", ivory, obsidian], ["dark", obsidian, ivory]];
const centred = (ground, art, width) => page(`<main>${art}</main>`, `body{background:${ground}}main{height:100%;display:grid;place-items:center}main svg{width:${width}px;height:auto}`);
for (const [mode, ground, ink] of modes) {
  await png(`splash/splash-${mode}-1290x2796.png`, centred(ground, logo("portrait", ink), 800), 1290, 2796);
  await png(`social/avatar-${mode}-1080.png`, centred(ground, logo("wordmark", ink), 660), 1080, 1080);
  await png(`social/share-${mode}-1200x630.png`, centred(ground, logo("full", ink), 640), 1200, 630);
  await png(`social/linkedin-cover-${mode}-1128x191.png`, centred(ground, logo("wide", ink), 520), 1128, 191);
  await png(`social/x-header-${mode}-1500x500.png`, centred(ground, logo("stacked", ink), 600), 1500, 500);
  await png(`social/facebook-cover-${mode}-1640x624.png`, centred(ground, logo("stacked", ink), 680), 1640, 624);
}

const statement = (ground, ink, title, body, { height, size, dot }) => page(
  `<main><i></i><h1 class="display">${title}</h1><footer><p>${body}</p>${logo("wordmark", ink)}</footer></main>`,
  `main{position:relative;height:100%;padding:88px;background:${ground};color:${ink};overflow:hidden;display:flex;flex-direction:column;justify-content:space-between}
   main>*{position:relative}h1{font-size:${size}px;max-width:9.5em}
   i{position:absolute!important;width:${dot}px;height:${dot}px;border-radius:50%;background:${ink};right:${-dot * 0.36}px;top:${height * 0.46}px}
   footer{display:flex;align-items:flex-end;justify-content:space-between;gap:80px}p{font-size:34px;line-height:1.45;max-width:14em}footer svg{width:220px;flex:none;color:${ink}}`,
);
const statements = {
  reputation: ["Paying buys no reputation.", "Membership never affects scores, search order or moderation."],
  "both-ways": ["Reputation works both ways.", "Models review agencies. Agencies, photographers and brands review models."],
  guardian: ["Under 18 means a guardian.", "A parent or legal guardian agrees first and can stop at any time."],
};
for (const [name, [title, body]] of Object.entries(statements)) {
  for (const [mode, ground, ink] of modes) {
    await png(`social/posts/${name}-${mode}-1080x1350.png`, statement(ground, ink, title, body, { height: 1350, size: 148, dot: 440 }), 1080, 1350);
  }
  await png(`social/stories/${name}-1080x1920.png`, statement(obsidian, ivory, title, body, { height: 1920, size: 156, dot: 500 }).replace("padding:88px", "padding:270px 88px 300px"), 1080, 1920);
}
await png("social/posts/photo-1080x1350.png", page(
  `<main><img src="${photo("camera")}"><div><h1 class="display">Know before you sign.</h1>${logo("wordmark", ivory)}</div></main>`,
  `main{height:100%;background:${obsidian};color:${ivory};display:grid;grid-template-rows:870px 1fr}img{width:1080px;height:870px;object-fit:cover;object-position:50% 45%}
   div{padding:0 88px 88px;display:flex;align-items:flex-end;justify-content:space-between}h1{font-size:104px;max-width:6em}svg{width:220px;flex:none}`,
), 1080, 1350);

const cardCss = `@page{size:91mm 61mm;margin:0}section{width:91mm;height:61mm;padding:10mm;break-after:page;overflow:hidden}section:last-child{break-after:auto}
.front{background:${obsidian};display:grid;place-items:center}.front svg{width:50mm}.back{background:${ivory};display:flex;flex-direction:column;justify-content:space-between}
h1{font-size:15pt}p{font-size:7.5pt;line-height:1.55}.back>div:last-child{display:flex;justify-content:space-between;align-items:flex-end}.back svg{width:19mm}`;
await pdf("stationery/business-card-85x55-3mm-bleed.pdf", page(
  `<section class="front">${logo("stacked", ivory)}</section><section class="back"><div><h1 class="heading">Your name</h1><p>Your role</p></div><div><p>name@modelagenciesdirectory.com<br>+000 00 000 0000<br>modelagenciesdirectory.com</p>${logo("wordmark")}</div></section>`, cardCss,
), "91mm", "61mm");
const letterCss = `@page{size:A4;margin:0}main{width:210mm;height:296.5mm;padding:20mm 25mm 16mm;background:#fff;display:flex;flex-direction:column}header svg{width:62mm}article{flex:1;padding-top:26mm;font-size:10.5pt;line-height:1.6}article p+p{margin-top:4mm}footer{border-top:.35mm solid ${champagne};padding-top:4mm;font-size:7.5pt;line-height:1.55;color:#6b6257}`;
const footer = "MAD. Model Agencies Directory. modelagenciesdirectory.com. support@modelagenciesdirectory.com<br>Operated by Velishe Model Management EOOD, company number (UIC) 208665737, Sofia, Bulgaria";
const letter = (body) => page(`<main><header>${logo("wide")}</header><article>${body}</article><footer>${footer}</footer></main>`, letterCss);
await pdf("stationery/letterhead-a4.pdf", letter(""), "210mm", "297mm");
save("stationery/email-signature.html", `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>MAD. email signature</title>
<body>
<table cellpadding="0" cellspacing="0" border="0" style="font-family:Inter,Helvetica,Arial,sans-serif;font-size:14px;line-height:21px;color:#0b0b0b;background:#f6f3ed">
  <tr>
    <td style="padding:18px 22px 18px 18px;border-right:1px solid #b69a6a"><img src="https://www.modelagenciesdirectory.com/brand/mark-ink.png" width="112" height="35" alt="MAD." style="display:block;border:0"></td>
    <td style="padding:18px 18px 18px 22px"><strong>Your name</strong><br>Your role<br><a href="mailto:name@modelagenciesdirectory.com" style="color:#0b0b0b">name@modelagenciesdirectory.com</a><br><a href="https://www.modelagenciesdirectory.com" style="color:#0b0b0b">modelagenciesdirectory.com</a></td>
  </tr>
</table>
</body>
</html>
`);

for (const [set, icons] of Object.entries({ site: siteIcons, app: appIcons })) {
  for (const [name, shapes] of Object.entries(icons)) save(`icons/${set}/${name}.svg`, `${icon(shapes)}\n`);
}

await pdf("MAD-brand-guidelines.pdf", guidelines(), "1600px", "900px");
await browser.close();
