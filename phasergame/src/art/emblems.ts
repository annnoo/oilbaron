import { livery } from './palette';

/** Emblem drawings on a 64×64 field, single ink colour `i` with `b` as background tint. */
const GLYPHS: Record<string, (i: string, b: string) => string> = {
  // A counting-house with columns
  imperial: (i) =>
    `<path fill="${i}" d="M32 10 54 22v4H10v-4zM12 46h40v4H12zM9 51h46v5H9z"/><g fill="${i}"><rect x="14" y="28" width="6" height="17"/><rect x="24" y="28" width="6" height="17"/><rect x="34" y="28" width="6" height="17"/><rect x="44" y="28" width="6" height="17"/></g>`,
  // A cube with three differently lit faces
  royal: (i, b) =>
    `<path fill="${i}" d="M32 8 54 20 32 32 10 20z"/><path fill="${i}" opacity=".72" d="M10 23 31 34.500V57L10 45.500z"/><path fill="${i}" opacity=".45" d="M54 23 33 34.500V57l21-11.500z"/><path d="M32 13 45 20 32 27 19 20z" fill="${b}" opacity=".45"/>`,
  american: (i) =>
    `<path fill="${i}" d="m32 7 6.600 16.600 17.800 1.200-13.700 11.500 4.400 17.300L32 44.100 16.900 53.600l4.400-17.300L7.600 24.800l17.800-1.200z"/>`,
  // An onion dome between two palms
  arabian: (i) =>
    `<path fill="${i}" d="M32 6c1.500 5 13 11 13 21 0 5-3 8-5 10H24c-2-2-5-5-5-10 0-10 11.500-16 13-21z"/><path fill="${i}" d="M20 39h24v4H20zM22 45h20v12h-6v-5a4 4 0 0 0-8 0v5h-6zM9 30h4v27H9zM51 30h4v27h-4z"/><circle cx="11" cy="26" r="4" fill="${i}"/><circle cx="53" cy="26" r="4" fill="${i}"/>`,
  // Two-tone pyramid and sun
  tower: (i) =>
    `<circle cx="49" cy="16" r="6.500" fill="${i}"/><path fill="${i}" d="M28 14 38 52H5z"/><path fill="${i}" opacity=".55" d="M30 14 59 52H41z"/>`,
  supra: (i) =>
    `<path fill="${i}" d="M32 6 52 27H41v9H23v-9H12zM23 40h18v6H23zM23 50h18v6H23z"/>`,
  // A strongbox plate with keyhole and rivets
  weemoco: (i, b) =>
    `<rect x="7" y="15" width="50" height="34" rx="4" fill="${i}"/><g fill="${b}"><circle cx="13.500" cy="21.500" r="2.600"/><circle cx="50.500" cy="21.500" r="2.600"/><circle cx="13.500" cy="42.500" r="2.600"/><circle cx="50.500" cy="42.500" r="2.600"/><path d="M32 21a7 7 0 0 1 3.500 13l2.500 9H26l2.500-9A7 7 0 0 1 32 21z"/></g>`,
  // A tank wagon
  purple: (i, b) =>
    `<rect x="6" y="19" width="33" height="20" rx="9" fill="${i}"/><path fill="${i}" d="M41 24h9l7 9v10H41z"/><path fill="${b}" d="M45 27.500h4l4 5.500h-8z"/><rect x="6" y="40" width="51" height="4" fill="${i}"/><g fill="${i}"><circle cx="16" cy="48" r="6"/><circle cx="29" cy="48" r="6"/><circle cx="49" cy="48" r="6"/></g><g fill="${b}"><circle cx="16" cy="48" r="2"/><circle cx="29" cy="48" r="2"/><circle cx="49" cy="48" r="2"/></g>`,
};

export function glyph(id: string, ink: string, back: string, letter = '?'): string {
  const g = GLYPHS[id];
  if (g) return g(ink, back);
  return `<text x="32" y="46" text-anchor="middle" font-family="serif" font-weight="700" font-size="40" fill="${ink}">${letter.slice(0, 1)}</text>`;
}

/** Enamel sign: ring, field and emblem. */
export function emblemSvg(id: string, size = 128, letter?: string): string {
  const l = livery(id);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 84 84"><circle cx="42" cy="42" r="41" fill="#20130b"/><circle cx="42" cy="42" r="38" fill="#fff3d6"/><circle cx="42" cy="42" r="34.500" fill="${l.main}"/><path d="M12 35a31 31 0 0 1 60 0 40 40 0 0 0-60 0z" fill="#fff" opacity=".16"/><g transform="translate(42 42) scale(.9) translate(-32 -32)">${glyph(id, l.ink, l.main, letter)}</g></svg>`;
}

/** One hat per seat, on a 64×64 field. */
const HATS: ((c: string) => string)[] = [
  (c) => `<path d="M19 12q13-4 26 0l-2 32H21z" fill="#2a1a10"/><path d="M20.400 35h23.200l-.5 8H21z" fill="${c}"/><ellipse cx="32" cy="46" rx="25" ry="6" fill="#2a1a10"/>`,
  (c) => `<path d="M14 42q0-26 18-26t18 26z" fill="#3b2a20"/><path d="M14 36q18 6 36 0v7H14z" fill="${c}"/><path d="M5 42q27 10 54 0 0 9-27 9T5 42z" fill="#3b2a20"/>`,
  (c) => `<path d="M17 42q-1-24 7-25 4 0 8 4 4-4 8-4 8 1 7 25z" fill="#9a6a3a"/><path d="M17 36q15 5 30 0l.4 7H16.600z" fill="${c}"/><path d="M3 36q4 10 29 10t29-10q0 17-29 17T3 36z" fill="#7d5229"/>`,
  (c) => `<path d="M8 40q0-20 26-21 20 0 21 16l3 8q-10 4-22 2L8 46z" fill="${c}"/><path d="M34 45q14 3 27 0 0 6-10 7-10 0-17-7z" fill="#2a1a10"/><circle cx="33" cy="19" r="3" fill="#2a1a10"/>`,
  (c) => `<path d="M40 24Q46 4 60 8q-4 14-16 20z" fill="${c}"/><path d="M17 40q0-19 15-19t15 19z" fill="#e8d3a4"/><path d="M17 34q15 5 30 0v7H17z" fill="${c}"/><ellipse cx="32" cy="43" rx="28" ry="7.500" fill="#d9bd83"/>`,
  (c) => `<path d="M13 39q2-23 19-23t19 23z" fill="#dcc99a"/><circle cx="32" cy="15" r="3" fill="#b79f68"/><path d="M13 33q19 6 38 0l.6 7H12.400z" fill="${c}"/><path d="M6 45q6-7 26-7t26 7q-4 5-26 5T6 45z" fill="#c9b27c"/>`,
];
export function hatSvg(seat: number, color: string, size = 64): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">${HATS[seat % HATS.length]!(color)}</svg>`;
}
