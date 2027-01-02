// A member's picture given by the team (Harel, 2027-01-02): `members.photo_key` in R2, read through our own
// route so every `avatar_url` in the app shows it with no change of its own. The key is in the address, so a
// new picture is a new address and a browser may keep each one for good.
export const photoUrl = (memberId: string, key: string) => `/api/members/${memberId}/photo?v=${key.match(/([0-9a-f]{8})[^/]*$/)?.[1] ?? "1"}`;

// A 384 px square JPEG is 20 to 60 KB.
export const MEMBER_PHOTO_MAX = 400 * 1024;
export const isJpeg = (b: Uint8Array) => b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
