import "server-only";
import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const ogSize = { width: 1200, height: 630 };

const asset = {
  mark: () => readFile(join(process.cwd(), "public/brand/mark-ink.png")),
  latin: () => readFile(join(process.cwd(), "node_modules/@fontsource/bodoni-moda/files/bodoni-moda-latin-500-normal.woff")),
  extended: () => readFile(join(process.cwd(), "node_modules/@fontsource/bodoni-moda/files/bodoni-moda-latin-ext-500-normal.woff")),
};

/** The picture shown when a page is shared: our mark, the page's name and one line about it. */
export async function shareImage(title: string, line: string, headers: Record<string, string> = {}) {
  const [mark, latin, extended] = await Promise.all([asset.mark(), asset.latin(), asset.extended()]);
  const size = title.length > 60 ? 60 : title.length > 34 ? 74 : 96;
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#f6f3ed", color: "#0b0b0b", padding: "64px 72px", fontFamily: "Bodoni" }}>
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      <img src={`data:image/png;base64,${mark.toString("base64")}`} width={206} height={64} />
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: size, lineHeight: 1.08, maxWidth: 1020 }}>{title}</div>
        <div style={{ width: 96, height: 3, background: "#b69a6a", margin: "36px 0 28px" }} />
        <div style={{ fontSize: 34, color: "#6b6257" }}>{line}</div>
      </div>
    </div>,
    { ...ogSize, headers, fonts: [{ name: "Bodoni", data: latin, weight: 500 }, { name: "Bodoni", data: extended, weight: 500 }] },
  );
}
