import "server-only";
import sharp from "sharp";
import { DomainError } from "@/lib/domain/errors";

export const MAX_FILE_BYTES = 4 * 1024 * 1024;

type Kind = { type: "application/pdf" | "image/jpeg" | "image/png" | "image/webp"; extension: string };

/** Decides the type from the contents. The name and the browser's claim are ignored. */
export function detectKind(data: Uint8Array): Kind | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...data.subarray(from, to));
  if (ascii(0, 5) === "%PDF-") return { type: "application/pdf", extension: "pdf" };
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { type: "image/jpeg", extension: "jpg" };
  if (data[0] === 0x89 && ascii(1, 4) === "PNG") return { type: "image/png", extension: "png" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { type: "image/webp", extension: "webp" };
  return null;
}

/**
 * Images are decoded and written again. That drops hidden data such as GPS
 * coordinates, and anything that only pretends to be an image.
 */
export async function cleanUpload(data: Buffer, imageOnly: boolean): Promise<{ data: Buffer; kind: Kind }> {
  if (data.length === 0 || data.length > MAX_FILE_BYTES) throw new DomainError("file_size");
  const kind = detectKind(data);
  if (!kind || (imageOnly && kind.type === "application/pdf")) throw new DomainError("file_type");
  if (kind.type === "application/pdf") return { data, kind };
  try {
    const image = sharp(data, { limitInputPixels: 50_000_000, failOn: "error" }).rotate().resize({ width: 3000, height: 3000, fit: "inside", withoutEnlargement: true });
    const output = kind.type === "image/png" ? image.png() : kind.type === "image/webp" ? image.webp({ quality: 88 }) : image.jpeg({ quality: 88 });
    return { data: await output.toBuffer(), kind };
  } catch {
    throw new DomainError("file_type");
  }
}
