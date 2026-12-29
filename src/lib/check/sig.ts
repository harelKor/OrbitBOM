// A short signature of a 3D model: the same placements and files give the same one, so saved Design
// check results can be told from an older model's, in the browser and on the server alike. Pure.
type SigModel = { studios: (string | null)[]; keys?: (string | null)[]; placements: { k: string; g?: number; t: number[] }[] };

export function modelSig(model: SigModel): string {
  const text = JSON.stringify([model.keys ?? model.studios, model.placements.map((p) => [p.k, p.g ?? 0, p.t.map((x) => Math.round(x * 1e5))])]);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return `${model.placements.length}-${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}
