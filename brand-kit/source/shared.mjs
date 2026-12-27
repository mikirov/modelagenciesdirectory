import { readFileSync } from "node:fs";
import { colour } from "./logo.mjs";

const asset = (path, type) => `data:${type};base64,${readFileSync(new URL(`../${path}`, import.meta.url)).toString("base64")}`;
const face = (family, file, weight, style = "normal") => `@font-face{font-family:"${family}";src:url(${asset(`fonts/${file}`, "font/woff2")}) format("woff2");font-weight:${weight};font-style:${style}}`;

export const photo = (name) => asset(`photography/${name}.webp`, "image/webp");
export const base = `${face("Bodoni Moda", "bodoni-moda-latin-opsz-normal.woff2", "400 900")}${face("Bodoni Moda", "bodoni-moda-latin-opsz-italic.woff2", "400 900", "italic")}${face("Inter", "inter-latin-wght-normal.woff2", "100 900")}
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%}
body{font-family:Inter,sans-serif;color:${colour.obsidian};background:${colour.ivory};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.display{font-family:"Bodoni Moda",serif;font-weight:400;letter-spacing:-.015em;line-height:1.04;font-variation-settings:"opsz" 30;text-wrap:balance}
.heading{font-family:"Bodoni Moda",serif;font-weight:500;letter-spacing:-.005em;line-height:1.18;font-variation-settings:"opsz" 11}
svg{display:block}`;
export const page = (body, css = "") => `<!doctype html><html lang="en"><meta charset="utf-8"><style>${base}${css}</style><body>${body}</body></html>`;
