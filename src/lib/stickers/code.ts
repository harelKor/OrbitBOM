// A sticker's short code (plan/part-stickers.md): 8 letters and digits, none that look alike
// (no 0 O, 1 I L, U V), so it can also be typed. The QR holds the site's address with the code.

export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTWXYZ";
export const CODE_LENGTH = 8;

// Always the live site, whatever address the app is open on: the sticker outlives the page that
// printed it. If the address ever changes, Inventory's Scan still reads old stickers (`codeIn`).
export const STICKER_ORIGIN = "https://orbitparts.duckdns.org";

export function newCode(): string {
  let out = "";
  // Bytes past the last whole run of the alphabet are thrown away, so every letter is as likely.
  const limit = 256 - (256 % CODE_ALPHABET.length);
  while (out.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limit && out.length < CODE_LENGTH) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
    }
  }
  return out;
}

const CODE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
export const isStickerCode = (text: string) => CODE.test(text);

export const stickerPath = (code: string) => `/s/${code}`;
export const stickerUrl = (code: string) => `${STICKER_ORIGIN}${stickerPath(code)}`;

// The code in something scanned, or null when it isn't one of our stickers (a barcode, a SKU, any
// other link). Only the code is taken: the app opens it on its own address.
export function codeIn(scanned: string): string | null {
  const m = scanned.trim().match(/^https?:\/\/[^/\s]+\/s\/([0-9a-z]+)\/?$/i);
  const code = m?.[1].toUpperCase();
  return code && isStickerCode(code) ? code : null;
}
