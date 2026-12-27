import { createPrivateKey, sign } from "node:crypto";

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

export function signJwt(header: { alg: "ES256" | "RS256"; kid?: string }, claims: object, pem: string): string {
  const body = `${encode({ typ: "JWT", ...header })}.${encode(claims)}`;
  const key = createPrivateKey(pem.replaceAll("\\n", "\n"));
  const signature = sign("sha256", Buffer.from(body), header.alg === "ES256" ? { key, dsaEncoding: "ieee-p1363" } : key);
  return `${body}.${signature.toString("base64url")}`;
}

/** Only for answers fetched from the store itself over TLS, never for anything a phone or a caller sent. */
export const claimsOf = <T>(jws: string): T => JSON.parse(Buffer.from(jws.split(".")[1] ?? "", "base64url").toString("utf8")) as T;
