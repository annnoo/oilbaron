import { glyph } from './emblems';
import { INK, livery, type Livery } from './palette';

/**
 * Board structures. Each drawing is 256×512 with its plot in the lower half, so
 * tall things rise into the square behind them. Light comes from the upper left.
 */
const W = 256;
const H = 512;
const wrap = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><g stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`;
const shadow = (cx: number, cy: number, rx: number, ry: number): string =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#1a0f06" opacity=".32" stroke="none"/>`;

function lattice(x: number, base: number, top: number, wBase: number, wTop: number, bays: number, leg: string, brace: string): string {
  const half = (y: number): number => (wTop + ((y - top) / (base - top)) * (wBase - wTop)) / 2;
  let s = '';
  let y = base;
  for (let i = 0; i < bays; i++) {
    const ny = y - ((base - top) * (bays - i)) / ((bays * (bays + 1)) / 2);
    s += `<path d="M${x - half(y)} ${y} ${x + half(ny)} ${ny}M${x + half(y)} ${y} ${x - half(ny)} ${ny}M${x - half(ny)} ${ny}H${x + half(ny)}" stroke="${INK}" stroke-width="9"/><path d="M${x - half(y)} ${y} ${x + half(ny)} ${ny}M${x + half(y)} ${y} ${x - half(ny)} ${ny}M${x - half(ny)} ${ny}H${x + half(ny)}" stroke="${brace}" stroke-width="4"/>`;
    y = ny;
  }
  const legs = `M${x - wBase / 2} ${base} ${x - wTop / 2} ${top}M${x + wBase / 2} ${base} ${x + wTop / 2} ${top}`;
  return `${s}<path d="${legs}" stroke="${INK}" stroke-width="15"/><path d="${legs}" stroke="${leg}" stroke-width="8"/>`;
}

function wildcat(): string {
  return wrap(
    shadow(136, 470, 96, 20) +
      lattice(120, 466, 240, 108, 30, 4, '#c79a62', '#a87b46') +
      `<rect x="98" y="222" width="44" height="18" fill="#8a5a30"/><path d="M120 240v220" stroke="#4a3020" stroke-width="4"/>` +
      `<path d="M168 470 204 410 242 470z" fill="#e9dcb8"/><path d="M204 410 194 470h20z" fill="#5b4329"/><rect x="84" y="446" width="72" height="22" fill="#a8733c"/>`,
  );
}

function derrick(l: Livery): string {
  return wrap(
    shadow(136, 474, 98, 20) +
      lattice(118, 470, 158, 118, 34, 5, l.main, l.light) +
      `<rect x="92" y="138" width="52" height="22" fill="${l.dark}"/><path d="M118 138V112" stroke-width="6"/><path d="M118 112 150 122 118 132z" fill="${l.main}"/>` +
      `<path d="M118 160v300" stroke="#2a1a10" stroke-width="4"/><path d="M162 420h70v52h-70z" fill="#c9b085"/><path d="M154 422 197 388l43 34z" fill="${l.dark}"/><rect x="186" y="440" width="22" height="32" fill="#3a2616"/>`,
  );
}

function tank(x: number, y: number, r: number, h: number, l: Livery): string {
  const ry = r * 0.3;
  return (
    `<path d="M${x - r} ${y - h}V${y}a${r} ${ry} 0 0 0 ${2 * r} 0V${y - h}z" fill="#e6dcc4"/>` +
    `<path d="M${x + r * 0.35} ${y - h}v${h + ry * 0.92}a${r} ${ry} 0 0 0 ${r * 0.65} -${ry * 0.92}V${y - h}z" fill="#a8987a" stroke="none"/>` +
    `<path d="M${x - r} ${y - h * 0.72}a${r} ${ry} 0 0 0 ${2 * r} 0v${h * 0.34}a${r} ${ry} 0 0 1 -${2 * r} 0z" fill="${l.main}"/>` +
    `<path d="M${x - r} ${y - h}a${r} ${ry} 0 0 0 ${2 * r} 0L${x} ${y - h - r * 0.62}z" fill="${l.dark}"/><path d="M${x} ${y - h - r * 0.62}v-12"/>`
  );
}
function tanks(l: Livery): string {
  return wrap(
    shadow(136, 470, 112, 22) + tank(170, 420, 52, 100, l) + tank(84, 456, 56, 92, l) + `<path d="M140 462h40v-26" stroke="#5a4a3a" stroke-width="8" fill="none"/>`,
  );
}

function pump(l: Livery): string {
  return wrap(
    shadow(128, 474, 108, 18) +
      `<rect x="34" y="452" width="190" height="22" fill="#8a6a44"/>` +
      `<path d="M100 452 130 330 160 452" fill="none" stroke-width="15"/><path d="M100 452 130 330 160 452" fill="none" stroke="${l.main}" stroke-width="8"/><path d="M112 404h36" stroke-width="6"/>` +
      `<rect x="178" y="408" width="44" height="44" fill="${l.dark}"/><circle cx="186" cy="424" r="20" fill="${l.main}"/><circle cx="186" cy="424" r="5" fill="${INK}"/>` +
      `<rect x="36" y="428" width="24" height="26" fill="#6a5a4a"/><path d="M48 428V366" stroke-width="5"/>`,
  );
}
/** Walking beam for the pump, drawn separately so it can nod. Pivot is the centre. */
export function beamSvg(id: string): string {
  const l = livery(id);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="128" viewBox="0 0 256 128"><g stroke="${INK}" stroke-width="5" stroke-linejoin="round"><path d="M52 54h142v18H52z" fill="${l.main}"/><path d="M58 38q-34 8-26 52 14-6 30-18z" fill="${l.dark}"/><rect x="182" y="48" width="26" height="34" fill="${l.dark}"/><circle cx="130" cy="63" r="9" fill="#e6dcc4"/></g></svg>`;
}

function refinery(l: Livery): string {
  const col = (x: number, top: number, w: number): string =>
    `<path d="M${x} 462V${top}q${w / 2} -${w * 0.6} ${w} 0v${462 - top}z" fill="#d9ccae"/><path d="M${x + w * 0.62} 462V${top - 4}q${w * 0.2} 0 ${w * 0.38} 4v${462 - top}z" fill="#a08f70" stroke="none"/><rect x="${x}" y="${top + 26}" width="${w}" height="20" fill="${l.main}"/><rect x="${x}" y="${top + 90}" width="${w}" height="12" fill="${l.main}"/>`;
  return wrap(
    shadow(136, 470, 114, 22) +
      `<path d="M196 462 202 196h26l6 266z" fill="#a5583c"/><path d="M201 226h28v18h-28z" fill="#e6dcc4"/>` +
      col(120, 262, 44) +
      col(66, 306, 40) +
      `<path d="M86 330h54M106 392h92" stroke-width="12"/><path d="M86 330h54M106 392h92" stroke="${l.light}" stroke-width="5"/>` +
      `<rect x="24" y="414" width="112" height="56" fill="${l.dark}"/><path d="M18 416 80 384l62 32z" fill="${l.main}"/><rect x="40" y="432" width="20" height="18" fill="#ffd98a"/><rect x="98" y="432" width="20" height="18" fill="#ffd98a"/>`,
  );
}

function windows(x: number, y: number, cols: number, rows: number, w: number, h: number, gx: number, gy: number): string {
  let s = '';
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      s += `<rect x="${x + c * gx}" y="${y + r * gy}" width="${w}" height="${h}" fill="${(r * 3 + c * 5) % 4 === 0 ? '#5a4632' : '#ffd98a'}" stroke-width="3"/>`;
  return s;
}
function sign(id: string, l: Livery, x: number, y: number, s: number): string {
  return `<circle cx="${x}" cy="${y}" r="${s}" fill="#fff3d6"/><circle cx="${x}" cy="${y}" r="${s * 0.86}" fill="${l.main}" stroke="none"/><g stroke="none" transform="translate(${x} ${y}) scale(${(s * 1.45) / 64}) translate(-32 -32)">${glyph(id, l.ink, l.main)}</g>`;
}

/** Head office in four stages, from a shed to a skyscraper. */
function office(id: string, l: Livery, stage: number): string {
  if (stage === 0)
    return wrap(
      shadow(132, 472, 112, 20) +
        `<rect x="36" y="366" width="184" height="106" fill="#c08a52"/><path d="M36 392h184M36 418h184M36 444h184" stroke-width="3" opacity=".45"/><path d="M20 370 128 296l108 74z" fill="${l.main}"/><path d="M128 296 236 370h-34L128 318z" fill="${l.dark}"/><rect x="106" y="418" width="44" height="54" fill="#4a2f1b"/>` +
        windows(54, 412, 1, 1, 34, 32, 0, 0) +
        windows(168, 412, 1, 1, 34, 32, 0, 0) +
        sign(id, l, 128, 362, 38),
    );
  if (stage === 1)
    return wrap(
      shadow(132, 474, 116, 20) +
        `<rect x="34" y="268" width="188" height="204" fill="#b4603f"/><path d="M190 268h32v204h-32z" fill="#7f3d27" stroke="none"/><path d="M34 268h188v204H34z" fill="none"/><rect x="22" y="246" width="212" height="28" fill="${l.main}"/><rect x="34" y="370" width="188" height="12" fill="#e6dcc4"/>` +
        windows(48, 290, 1, 1, 28, 42, 0, 0) +
        windows(180, 290, 1, 1, 28, 42, 0, 0) +
        windows(50, 402, 1, 1, 32, 42, 0, 0) +
        windows(174, 402, 1, 1, 32, 42, 0, 0) +
        `<path d="M102 472v-54a26 26 0 0 1 52 0v54z" fill="#4a2f1b"/>` +
        sign(id, l, 128, 312, 42),
    );
  if (stage === 2)
    return wrap(
      shadow(132, 476, 118, 20) +
        `<rect x="38" y="170" width="180" height="302" fill="#dccba4"/><path d="M182 170h36v302h-36z" fill="#a8946a" stroke="none"/><path d="M38 170h180v302H38z" fill="none"/><path d="M26 170h204v-20H26z" fill="${l.main}"/><path d="M62 150 128 112l66 38z" fill="${l.dark}"/>` +
        windows(52, 264, 4, 3, 24, 34, 42, 48) +
        `<rect x="38" y="406" width="180" height="66" fill="${l.main}"/><path d="M108 472v-46h40v46z" fill="#3a2616"/><rect x="54" y="424" width="34" height="32" fill="#ffd98a"/><rect x="168" y="424" width="34" height="32" fill="#ffd98a"/>` +
        sign(id, l, 128, 212, 40),
    );
  return wrap(
    shadow(132, 478, 120, 20) +
      `<path d="M128 14v46" stroke-width="7"/><path d="M128 16 164 27 128 40z" fill="${l.main}"/><path d="M100 96 128 56l28 40z" fill="${l.main}"/><rect x="92" y="94" width="72" height="60" fill="#e8d9b4"/><rect x="66" y="150" width="124" height="120" fill="#dccba4"/><rect x="42" y="262" width="172" height="210" fill="#dccba4"/><g fill="#a8946a" stroke="none"><path d="M142 96h20v56h-20zM164 152h24v110h-24zM182 264h30v206h-30z"/></g><path d="M66 150h124M42 264h172" stroke="${l.main}" stroke-width="12"/><path d="M92 94h72v60M66 150v112M190 150v112M42 264v208h172V264" fill="none"/>` +
      windows(104, 108, 2, 1, 16, 28, 30, 0) +
      windows(56, 284, 4, 2, 24, 34, 40, 48) +
      `<rect x="42" y="396" width="172" height="76" fill="${l.main}"/><path d="M108 472v-52h40v52z" fill="#3a2616"/><rect x="58" y="416" width="34" height="38" fill="#ffd98a"/><rect x="164" y="416" width="34" height="38" fill="#ffd98a"/>` +
      sign(id, l, 128, 208, 42),
  );
}

export const STRUCTURES = ['derrick', 'pump', 'tanks', 'refinery'] as const;
export type Structure = (typeof STRUCTURES)[number];

export function buildingSvg(id: string, what: Structure | 'hq0' | 'hq1' | 'hq2' | 'hq3'): string {
  const l = livery(id);
  switch (what) {
    case 'derrick':
      return derrick(l);
    case 'pump':
      return pump(l);
    case 'tanks':
      return tanks(l);
    case 'refinery':
      return refinery(l);
    default:
      return office(id, l, Number(what[2]));
  }
}
export const wildcatSvg = wildcat;

/** Head office stage by company size, relative to the size the engine calls safe where it has one. */
export function officeStage(size: number): number {
  return size >= 22 ? 3 : size >= 11 ? 2 : size >= 5 ? 1 : 0;
}
/** What stands on a square: bigger companies show heavier industry. */
export function structureFor(order: number, size: number, seed: number): Structure {
  const pool: Structure[] = size < 4 ? ['derrick', 'pump'] : size < 9 ? ['derrick', 'pump', 'tanks'] : ['derrick', 'refinery', 'pump', 'tanks'];
  return pool[(order + (seed % 2)) % pool.length]!;
}
