import type Phaser from 'phaser';
import { STRUCTURES, beamSvg, buildingSvg, wildcatSvg } from './buildings';
import { emblemSvg } from './emblems';
import type { MoveKind } from '../game/rules';

export const KIND_COLOR: Record<MoveKind, string> = {
  lone: '#6d5a48',
  grow: '#3d7a2a',
  found: '#b0760a',
  merge: '#b3331a',
  blocked: '#4c4540',
};
const KIND_GLYPH: Record<MoveKind, string> = {
  lone: '<path d="M10 28 15 5h2l5 23M12 20h8M11 25l10-5M13 14l6 0M20 25l-8-5"/>',
  grow: '<path d="M16 27V7M7 15l9-9 9 9"/>',
  found: '<path d="M9 28V5M9 6l16 5-16 6"/>',
  merge: '<path d="M4 16h9M9 11l5 5-5 5M28 16h-9M23 11l-5 5 5 5"/>',
  blocked: '<path d="M8 8l16 16M24 8 8 24"/>',
};
export const kindSvg = (k: MoveKind, color: string, size = 32): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" stroke="${color}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${KIND_GLYPH[k]}</svg>`;

const markSvg = (k: MoveKind): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64"><rect x="7" y="9" width="52" height="50" rx="9" fill="#1a0f06" opacity=".4"/><rect x="5" y="5" width="54" height="52" rx="9" fill="#fff6df" stroke="${KIND_COLOR[k]}" stroke-width="5"/><g transform="translate(16 15)" fill="none" stroke="${KIND_COLOR[k]}" stroke-width="4.200" stroke-linecap="round" stroke-linejoin="round">${KIND_GLYPH[k]}</g></svg>`;

const X_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64"><path d="M16 16 48 48M48 16 16 48" stroke="#4a2c17" stroke-width="7" stroke-linecap="round" opacity=".55"/></svg>`;
const RING = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 64 64"><rect x="3" y="3" width="58" height="58" rx="9" fill="none" stroke="#2a1a10" stroke-width="6"/><rect x="3" y="3" width="58" height="58" rx="9" fill="none" stroke="#ffe08a" stroke-width="3.200"/></svg>`;
const SPARK = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64"><circle cx="32" cy="32" r="19" fill="#fff6df" stroke="#b3331a" stroke-width="4"/><g transform="translate(16 16)" fill="none" stroke="#b3331a" stroke-width="4.200" stroke-linecap="round" stroke-linejoin="round">${KIND_GLYPH.merge}</g></svg>`;

function raster(svg: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = () => reject(new Error('drawing failed to load'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

async function add(tex: Phaser.Textures.TextureManager, name: string, svg: string): Promise<void> {
  if (tex.exists(name)) return;
  const c = await raster(svg);
  if (!tex.exists(name)) tex.addCanvas(name, c);
}

export async function loadCommon(tex: Phaser.Textures.TextureManager): Promise<void> {
  const kinds: MoveKind[] = ['lone', 'grow', 'found', 'merge', 'blocked'];
  await Promise.all([
    add(tex, 'wildcat', wildcatSvg()),
    ...kinds.map((k) => add(tex, `mark-${k}`, markSvg(k))),
    add(tex, 'discarded', X_SVG),
    add(tex, 'ring', RING),
    add(tex, 'spot', SPARK),
  ]);
  if (!tex.exists('dot')) {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.5, 'rgba(255,255,255,.75)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 32, 32);
    tex.addCanvas('dot', c);
  }
}

export async function loadCompanies(tex: Phaser.Textures.TextureManager, ids: { id: string; letter?: string }[]): Promise<void> {
  await Promise.all(
    ids.flatMap(({ id, letter }) => [
      ...STRUCTURES.map((s) => add(tex, `${s}-${id}`, buildingSvg(id, s))),
      ...(['hq0', 'hq1', 'hq2', 'hq3'] as const).map((s) => add(tex, `${s}-${id}`, buildingSvg(id, s))),
      add(tex, `beam-${id}`, beamSvg(id)),
      add(tex, `emblem-${id}`, emblemSvg(id, 128, letter)),
    ]),
  );
}
export { raster };
