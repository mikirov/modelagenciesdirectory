import { readFileSync } from "node:fs";

const shapes = JSON.parse(readFileSync(new URL("./outlines.json", import.meta.url), "utf8"));

export const colour = { obsidian: "#0b0b0b", ivory: "#f6f3ed", champagne: "#b69a6a", stone: "#d9d3c9", taupe: "#8d8276", white: "#fffefc" };

const drawn = new Set(["word", "m"]);
const path = (name, transform) => `<path${drawn.has(name) ? ' fill-rule="evenodd"' : ""}${transform ? ` transform="${transform}"` : ""} d="${shapes[name]}"/>`;
const rect = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const founder = ["by", "founder", "management"].map((name) => path(name)).join("");
const founderRules = rect(148, 236.4, 150, 1.2) + rect(365, 236.4, 156, 1.2);

const layouts = {
  full: { box: [97, 47.9, 474, 297.6], letters: path("word") + path("descriptor") + founder, rules: founderRules },
  stacked: { box: [97, 47.9, 474, 146.8], letters: path("word") + path("descriptor") },
  wide: {
    box: [81.8, 424, 449.4, 74],
    letters: path("word", "translate(-5.95 403.2) scale(.5365)") + ["wideFirst", "wideSecond", "wideBy", "wideFounder"].map((name) => path(name)).join(""),
    rules: rect(298, 424, 1, 74) + rect(327, 486, 38.5, 1) + rect(491, 486, 40, 1),
  },
  wordmark: { box: [163.6, 47.9, 357.8, 110.1], letters: path("word") },
  monogram: { box: [163.6, 49.9, 135.8, 107.65], letters: path("m") },
  portrait: {
    box: [163.6, 47.9, 357.8, 381],
    letters: path("word") + path("twoFirst", "translate(173.5 208) scale(1.127)") + path("twoSecond", "translate(173.5 211) scale(1.127)") + `<g transform="translate(8.5 82)">${founder}</g>`,
    rules: `<g transform="translate(8.5 82)">${rect(168, 236.4, 130, 1.2)}${rect(365, 236.4, 134, 1.2)}</g>`,
  },
};

export const layoutNames = Object.keys(layouts);
export const ratio = (name) => layouts[name].box[2] / layouts[name].box[3];

export function logo(name, ink = colour.obsidian, { rule = colour.champagne, attributes = "" } = {}) {
  const { box, letters, rules } = layouts[name];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(" ")}" ${attributes}><g fill="${ink}">${letters}</g>${rules ? `<g fill="${rule}">${rules}</g>` : ""}</svg>`;
}

export function appIcon({ ground, ink, shape = "wordmark", share, radius = 0, size = 1024 }) {
  const [x, y, w, h] = layouts[shape].box;
  const scale = (size * share) / w;
  const back = ground ? `<rect width="${size}" height="${size}" rx="${radius}" fill="${ground}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${back}<g fill="${ink}" transform="translate(${(size - w * scale) / 2} ${(size - h * scale) / 2}) scale(${scale}) translate(${-x} ${-y})">${layouts[shape].letters}</g></svg>`;
}
