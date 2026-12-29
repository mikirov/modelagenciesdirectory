import "server-only";
import { readFile } from "node:fs/promises";
import PDFDocument from "pdfkit";
import { encode } from "uqr";
import { documentContent, type Line, type Sale } from "./document";

const font = {
  regular: () => readFile(new URL("./fonts/Inter-Regular.ttf", import.meta.url)),
  bold: () => readFile(new URL("./fonts/Inter-SemiBold.ttf", import.meta.url)),
};

const MM = 72 / 25.4;
/** Annex 18а asks for at least 18 × 18 mm. */
const QR_SIZE = 34 * MM;
const LEFT = 56, WIDTH = 595.28 - 2 * LEFT, RIGHT = LEFT + WIDTH;
const INK = "#0b0b0b", SOFT = "#6b6257", RULE = "#b69a6a";

export async function salePdf(sale: Sale): Promise<Buffer> {
  const [regular, bold] = await Promise.all([font.regular(), font.bold()]);
  const content = documentContent(sale);
  const pdf = new PDFDocument({
    size: "A4", margin: 0, font: regular as unknown as string,
    info: { Title: `${content.title} ${content.document[0]!.value}`, Author: sale.seller.nameLatin, CreationDate: sale.issuedAt, ModDate: sale.issuedAt },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => pdf.on("data", (chunk: Buffer) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject));
  pdf.registerFont("regular", regular as unknown as ArrayBuffer).registerFont("bold", bold as unknown as ArrayBuffer);

  const write = (text: string, x: number, y: number, options: { size?: number; bold?: boolean; color?: string; width?: number; align?: "left" | "right" | "center" } = {}) => {
    pdf.font(options.bold ? "bold" : "regular").fontSize(options.size ?? 9.5).fillColor(options.color ?? INK)
      .text(text, x, y, { width: options.width ?? WIDTH, align: options.align ?? "left", lineGap: 2 });
    return pdf.y;
  };
  const rule = (y: number) => pdf.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.7).strokeColor(RULE).stroke();
  const rows = (lines: Line[], x: number, top: number, width: number, labelWidth: number) => lines.reduce((y, line) => {
    const end = write(`${line.label} / ${line.latin}`, x, y, { size: 8, color: SOFT, width: labelWidth });
    return Math.max(end, write(line.value, x + labelWidth + 8, y - 1, { width: width - labelWidth - 8 })) + 4;
  }, top);

  let y = 52;
  if (content.test) y = write("ТЕСТ, НЕ Е ДАНЪЧЕН ДОКУМЕНТ / TEST, NOT A TAX DOCUMENT", LEFT, y, { bold: true, color: "#a3261b", size: 11 }) + 10;
  y = write("MAD.", LEFT, y, { bold: true, size: 20 }) + 10;
  y = write(content.title, LEFT, y, { bold: true, size: 15 });
  y = write(`${content.titleLatin}, ${content.basis}`, LEFT, y + 1, { size: 8.5, color: SOFT }) + 10;
  rule(y);

  y = rows(content.document, LEFT, y + 14, WIDTH, 190) + 6;
  rule(y);

  const half = (WIDTH - 24) / 2, second = LEFT + half + 24, partyTop = y + 14;
  const sellerTop = write("Продавач / Seller", LEFT, partyTop, { size: 8, color: SOFT, width: half }) + 2;
  const sellerEnd = content.seller.reduce((at, text, index) => write(text, LEFT, at, { bold: index === 0, width: half }), sellerTop);
  write(content.buyer, second, write("Клиент / Customer", second, partyTop, { size: 8, color: SOFT, width: half }) + 2, { bold: true, width: half });
  y = sellerEnd + 12;
  rule(y);

  const columns = [
    { title: "Услуга / Service", x: LEFT, width: 215, align: "left" as const },
    { title: "Дан. група / Tax group", x: LEFT + 222, width: 62, align: "center" as const },
    { title: "Кол. / Qty", x: LEFT + 290, width: 40, align: "center" as const },
    { title: "Ед. цена без ДДС / Unit price, net", x: LEFT + 334, width: 72, align: "right" as const },
    { title: "Стойност с ДДС / Value, VAT incl.", x: LEFT + 412, width: WIDTH - 412, align: "right" as const },
  ];
  y = Math.max(...columns.map((column) => write(column.title, column.x, y + 12, { size: 7.5, color: SOFT, width: column.width, align: column.align }))) + 6;
  const values = [content.item.name, content.item.group, content.item.quantity, content.item.unitPrice, content.item.value];
  const nameEnd = Math.max(...columns.map((column, index) => write(values[index]!, column.x, y, { width: column.width, align: column.align, bold: index === 0 })));
  y = write(`${content.item.latin}\n${content.item.period}`, LEFT, nameEnd + 1, { size: 8, color: SOFT, width: 215 }) + 12;
  rule(y);

  const totalsTop = y + 16;
  const { data, size } = encode(content.qr, { ecc: "M", border: 0 });
  const cell = QR_SIZE / size;
  pdf.fillColor("#000000");
  data.forEach((row, line) => row.forEach((dark, column) => {
    if (dark) pdf.rect(LEFT + column * cell, totalsTop + line * cell, cell + 0.02, cell + 0.02);
  }));
  pdf.fill();

  const totalsLeft = LEFT + QR_SIZE + 30;
  const totalsEnd = rows(content.totals, totalsLeft, totalsTop, RIGHT - totalsLeft, 150);
  y = Math.max(totalsEnd, totalsTop + QR_SIZE) + 14;
  if (content.note) write(content.note, LEFT, y, { size: 8.5, color: SOFT });
  pdf.end();
  return done;
}
