const HIGH = new TextDecoder("windows-1251").decode(Uint8Array.from({ length: 128 }, (_, index) => index + 128));
const CODES = new Map([...HIGH].map((char, index) => [char, index + 128]));

export function windows1251(text: string): Buffer {
  return Buffer.from([...text].map((char) => {
    const code = char.codePointAt(0)!;
    const byte = code < 128 ? code : CODES.get(char);
    if (byte === undefined) throw new Error(`Not in windows-1251: U+${code.toString(16)}`);
    return byte;
  }));
}
