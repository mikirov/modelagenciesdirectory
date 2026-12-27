import { mkdirSync, writeFileSync } from "node:fs";

const dual = (name, light, dark, usage) => ({ name, value: { light, dark }, usage });
const one = (name, value, usage) => ({ name, value, usage });
const style = (name, fontSize, lineHeight, fontWeight, extra = {}) => ({ name, fontSize, lineHeight, fontWeight, ...extra });

export const tokens = {
  name: "MAD.",
  version: 1,
  color: {
    themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }],
    tokens: [
      one("obsidian", "#0b0b0b", "Brand colour. The logo in ink, and the ground of the dark theme. Fixed in both themes."),
      one("ivory", "#f6f3ed", "Brand colour. Default ground, and the logo on Obsidian. Fixed in both themes."),
      one("champagne", "#b69a6a", "Brand colour. Rules, outlines and stars. 2.4:1 on Ivory, so never text in the light theme."),
      one("stone", "#d9d3c9", "Brand colour. Dividers and empty stars on light grounds."),
      one("taupe", "#8d8276", "Brand colour. Borders of form fields. 3.3:1 on Ivory, so never small text there."),
      one("white", "#fffefc", "Brand colour. Cards on Ivory."),
      dual("ground", "#f6f3ed", "#0b0b0b", "Page and screen background."),
      dual("surface", "#fffefc", "#171615", "Cards, sheets, fields and the tab bar. Always separated from ground by a line."),
      dual("sunken", "#efeae2", "#121110", "Notices, empty states, chips and disabled fields."),
      dual("ink", "#0b0b0b", "#f6f3ed", "Main text and icons on ground, surface and sunken. Fill of the primary button. Focus ring."),
      dual("on-ink", "#f6f3ed", "#0b0b0b", "Text on an ink fill."),
      dual("ink-soft", "#6b6257", "#a0968a", "Secondary text on ground, surface and sunken."),
      dual("line", "#d9d3c9", "#332f2a", "Dividers and card outlines. Decorative only."),
      dual("control", "#8d8276", "#8d8276", "Borders of fields and checkboxes. At least 3:1 on ground and surface."),
      dual("gold", "#b69a6a", "#b69a6a", "Rating stars, secondary button outline, broken rule, unread dot. Never text in the light theme."),
      dual("gold-text", "#7d6740", "#c4ac84", "Small gold text and the verified seal on ground, surface and sunken."),
      dual("positive", "#35573f", "#9cc3a6", "Success. Always with a word."),
      dual("caution", "#76530f", "#dcb766", "Needs attention. Always with a word."),
      dual("negative", "#8c2f23", "#e79a8d", "Errors and destructive actions. Always with a word."),
    ],
  },
  type: {
    fonts: [
      { family: "Bodoni Moda", file: "fonts/bodoni-moda-latin-opsz-normal.woff2", weight: "400 900" },
      { family: "Bodoni Moda", file: "fonts/bodoni-moda-latin-opsz-italic.woff2", weight: "400 900", style: "italic" },
      { family: "Inter", file: "fonts/inter-latin-wght-normal.woff2", weight: "100 900" },
    ],
    families: {
      display: "\"Bodoni Moda\", Didot, \"Bodoni 72\", Georgia, serif",
      sans: "Inter, system-ui, -apple-system, \"Segoe UI\", sans-serif",
    },
    groups: [
      { name: "Display", family: "display", styles: [
        style("title", "44px", 1.04, 400, { letterSpacing: "-0.015em", opticalSize: 30, sample: "Know before you sign", usage: "Page titles on the website, from 768px wide." }),
        style("title-phone", "34px", 1.04, 400, { letterSpacing: "-0.015em", opticalSize: 30, sample: "Know before you sign", usage: "Screen titles in the app and on small screens." }),
        style("heading", "26px", 1.18, 500, { letterSpacing: "-0.005em", opticalSize: 11, sample: "Reputation works both ways", usage: "Section headings." }),
        style("heading-phone", "22px", 1.18, 500, { letterSpacing: "-0.005em", opticalSize: 11, sample: "Reputation works both ways", usage: "Section headings and sheet titles in the app. Bodoni Moda never goes below 20px, except panel-title." }),
        style("panel-title", "17px", 1.35, 600, { letterSpacing: "0.09em", opticalSize: 11, sample: "FINANCIAL REPORTS", usage: "Panel titles in the member area, in capitals as on the brand sheet. One per panel." }),
      ] },
      { name: "Text", family: "sans", styles: [
        style("lead", "17px", 1.7, 400, { sample: "MAD. collects first-hand experience from people who can show that they worked together.", usage: "Introductions and long reading. At most 66 characters a line." }),
        style("body", "16px", 1.6, 400, { sample: "Every review is checked before it is published.", usage: "Default text and every form field." }),
        style("button", "15px", 1.25, 500, { sample: "Search the directory", usage: "Buttons and tabs. 16px in the app." }),
        style("small", "14px", 1.45, 400, { sample: "Last payment 4 March", usage: "Notes, dates and field labels in lists." }),
        style("label", "13px", 1.45, 500, { sample: "Verified business", usage: "Badges, chips and tab bar labels. The smallest size." }),
        style("figure", "24px", 1.25, 500, { sample: "EUR 4,200.00", usage: "Amounts and scores. Tabular figures." }),
      ] },
    ],
  },
  spacing: { tokens: [
    one("space-1", "4px", "Between an icon and its dot."),
    one("space-2", "8px", "Inside badges, between an icon and its word."),
    one("space-3", "12px", "Between related lines, between buttons."),
    one("space-4", "16px", "List rows, gap between cards on a phone."),
    one("space-5", "20px", "Screen margin and card padding on a phone."),
    one("space-6", "24px", "Between form fields."),
    one("space-7", "28px", "Card padding from 768px wide."),
    one("space-10", "40px", "Screen margin from 768px wide, between groups."),
    one("space-14", "56px", "Between sections on a phone."),
    one("space-24", "96px", "Between sections on the website."),
  ] },
  radius: { tokens: [
    one("radius-control", "7px", "Buttons, fields, chips."),
    one("radius-card", "10px", "Cards, panels, empty states."),
    one("radius-sheet", "20px", "Top corners of a bottom sheet in the app. New for the app."),
  ] },
  size: { tokens: [
    one("target", "44px", "Smallest touch target, and the height of buttons and fields. 48px on Android."),
    one("tab-bar", "72px", "Phone tab bar, without the home indicator."),
    one("icon", "20px", "Default icon. 24px in the tab bar."),
  ] },
};

const themeBlock = (id) => tokens.color.tokens.filter((t) => typeof t.value === "object").map((t) => `  --${t.name}: ${t.value[id]};`).join("\n");
const plain = (list) => list.map((t) => `  --${t.name}: ${t.value};`).join("\n");
export const tokensCss = `/* MAD. — generated from tokens.json */
:root {
${plain(tokens.color.tokens.filter((t) => typeof t.value === "string"))}
${plain([...tokens.spacing.tokens, ...tokens.radius.tokens, ...tokens.size.tokens])}
  --font-display: ${tokens.type.families.display};
  --font-sans: ${tokens.type.families.sans};
}

:root,
[data-theme="light"] {
  color-scheme: light;
${themeBlock("light")}
}

[data-theme="dark"] {
  color-scheme: dark;
${themeBlock("dark")}
}
`;

const folder = new URL("../tokens/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("tokens.json", folder), `${JSON.stringify(tokens, null, 2)}\n`);
writeFileSync(new URL("tokens.css", folder), tokensCss);
