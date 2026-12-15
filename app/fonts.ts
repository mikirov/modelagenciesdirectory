import localFont from "next/font/local";

/**
 * Self-hosted, so visitors' browsers never contact a font provider. Only the
 * basic Latin files are preloaded. Others load when a page needs their letters.
 * Next.js reads these options at build time, so every value has to be written out.
 */

const inter = localFont({ src: "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", variable: "--font-inter", weight: "100 900", display: "swap" });
const interExt = localFont({ src: "../node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2", variable: "--font-inter-ext", weight: "100 900", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });
const interCyrillic = localFont({ src: "../node_modules/@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2", variable: "--font-inter-cyrillic", weight: "100 900", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }] });
const bodoni = localFont({ src: "../node_modules/@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-opsz-normal.woff2", variable: "--font-bodoni", weight: "400 900", display: "swap", adjustFontFallback: "Times New Roman" });
const bodoniExt = localFont({ src: "../node_modules/@fontsource-variable/bodoni-moda/files/bodoni-moda-latin-ext-opsz-normal.woff2", variable: "--font-bodoni-ext", weight: "400 900", display: "swap", preload: false, adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF" }] });

export const fontVariables = [inter, interExt, interCyrillic, bodoni, bodoniExt].map((font) => font.variable).join(" ");
