import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { appIcon, colour, logo } from "./logo.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const site = fileURLToPath(new URL("../../", import.meta.url));
const save = (path, content) => writeFileSync(site + path, content);
const { obsidian, ivory } = colour;

const versions = {
  lockup: { layout: "full", frame: [94, 46, 480, 303] },
  mark: { layout: "wordmark", frame: [163, 47, 360, 112] },
  wide: { layout: "wide", frame: [80, 422, 454, 78] },
};
const framed = (version, ink) => {
  const { layout, frame } = versions[version];
  return logo(layout, ink).replace(/viewBox="[^"]*" /, `viewBox="${frame.join(" ")}" width="${frame[2]}" height="${frame[3]}"`);
};
for (const version of Object.keys(versions)) {
  save(`public/brand/${version}-ink.svg`, `${framed(version, obsidian)}\n`);
  save(`public/brand/${version}-ivory.svg`, `${framed(version, ivory)}\n`);
}

const tabIcon = { ground: ivory, ink: obsidian, shape: "monogram", share: 0.76, radius: 220 };
const themes = `<style>rect{fill:${ivory}}g{fill:${obsidian}}@media(prefers-color-scheme:dark){rect{fill:${obsidian}}g{fill:${ivory}}}</style>`;
save("app/icon.svg", `${appIcon(tabIcon).replace(">", `>${themes}`)}\n`);

const browser = await chromium.launch();
const tab = await browser.newPage();
async function png(svg, width, height, artWidth = width, background = "transparent") {
  await tab.setViewportSize({ width, height });
  await tab.setContent(`<!doctype html><style>*{margin:0}body{height:100vh;display:grid;place-items:center;background:${background}}svg{display:block;width:${artWidth}px;height:auto}</style>${svg}`);
  return tab.screenshot({ omitBackground: background === "transparent" });
}

save("public/brand/mark-ink.png", await png(framed("mark", obsidian), 720, 224));
save("public/brand/share.png", await png(framed("lockup", obsidian), 1200, 630, 700, ivory));
const square = (size) => png(framed("mark", obsidian), size, size, size * 0.766, ivory);
save("public/brand/icon-512.png", await square(512));
save("public/brand/logo-120.png", await square(120));
save("app/apple-icon.png", await square(180));

const sizes = [16, 32, 48];
const images = [];
for (const size of sizes) images.push(await png(appIcon(tabIcon), size, size));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  header.writeUInt8(size, at);
  header.writeUInt8(size, at + 1);
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(images[i].length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += images[i].length;
});
save("app/favicon.ico", Buffer.concat([header, ...images]));
await browser.close();
