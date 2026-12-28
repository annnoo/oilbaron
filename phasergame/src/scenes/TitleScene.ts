import Phaser from 'phaser';
import { raster } from '../art/textures';
import { buildingSvg, beamSvg, wildcatSvg } from '../art/buildings';
import { settings } from '../game/settings';

/** Evening panorama behind the title and the final ranking. */
const sky = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1f3d4a"/><stop offset=".38" stop-color="#5d7a72"/><stop offset=".6" stop-color="#e2a65a"/><stop offset=".74" stop-color="#f6cf86"/></linearGradient><radialGradient id="g"><stop offset="0" stop-color="#fff0bf"/><stop offset=".22" stop-color="#ffdf94" stop-opacity=".85"/><stop offset="1" stop-color="#ffcf75" stop-opacity="0"/></radialGradient></defs><rect width="1920" height="1080" fill="url(#s)"/>${rays()}<circle cx="1290" cy="700" r="520" fill="url(#g)"/><circle cx="1290" cy="700" r="112" fill="#fff1c4"/><g fill="#fbe3ad" opacity=".5"><path d="M120 300q90-50 190-22 60-60 160-22 90-20 130 44H110zM1430 210q70-40 160-18 70-44 150 0 60-4 90 34h-420zM760 130q60-34 130-14 60-26 110 14l40 20H730z"/></g></svg>`;
function rays(): string {
  let s = '<g fill="#fff0bf" opacity=".12">';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const b = a + 0.12;
    const p = (t: number): string => `${1290 + Math.cos(t) * 1900} ${700 + Math.sin(t) * 1900}`;
    s += `<path d="M1290 700 ${p(a)} ${p(b)}z"/>`;
  }
  return `${s}</g>`;
}
const far = (): string => {
  const tower = (x: number, y: number, h: number): string => {
    const w = h * 0.3;
    let s = `M${x - w / 2} ${y} ${x - w / 9} ${y - h}h${w / 4.5}L${x + w / 2} ${y}`;
    for (let i = 0; i < 4; i++) {
      const a = y - (h * i) / 4;
      const b = y - (h * (i + 1)) / 4;
      const f = (v: number): number => (w / 2) * (1 - ((y - v) / h) * 0.78);
      s += `M${x - f(a)} ${a} ${x + f(b)} ${b}M${x + f(a)} ${a} ${x - f(b)} ${b}`;
    }
    return s;
  };
  let t = '';
  [90, 210, 300, 470, 610, 700, 880, 1010, 1100, 1480, 1590, 1730, 1840].forEach((x, i) => (t += tower(x, 800 - ((i * 37) % 26), 96 + ((i * 53) % 74))));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080"><path fill="#9c6b4a" d="M0 760 180 700h170l60 40 210 6 90-70h230l70 66 240 8 160-90h220l80 84 210-10v340H0z"/><path fill="none" stroke="#4b2c1d" stroke-width="5" d="${t}"/><path fill="#6d4329" d="M0 806q260-46 560-10t620-6 740 8v282H0z"/></svg>`;
};
const near = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080"><path fill="#4a2b19" d="M0 912q340-66 760-28t700-14 460 0v210H0z"/><path fill="#2c180d" d="M0 1002q420-46 900-14t1020-10v102H0z"/><g fill="none" stroke="#2c180d" stroke-width="7"><path d="M0 958h1920"/></g><g fill="#2c180d">${Array.from({ length: 16 }, (_, i) => `<rect x="${i * 124 + 20}" y="930" width="11" height="62"/>`).join('')}</g></svg>`;

export class TitleScene extends Phaser.Scene {
  private layers: { o: Phaser.GameObjects.Components.Transform; x: number; y: number; k: number }[] = [];
  private beam: Phaser.GameObjects.Image | null = null;
  private mx = 0;

  constructor() {
    super('TitleScene');
  }

  create(data: { victory?: boolean }): void {
    this.layers = [];
    this.beam = null;
    const { width: w, height: h } = this.scale;
    const s = Math.max(w / 1920, h / 1080);
    const X = (x: number): number => w / 2 + (x - 960) * s;
    const Y = (y: number): number => h - (1080 - y) * s;
    this.cameras.main.setBackgroundColor('#1f3d4a');
    const need: [string, string][] = [
      ['t-sky', sky()],
      ['t-far', far()],
      ['t-near', near()],
      ['wildcat', wildcatSvg()],
      ['derrick-american', buildingSvg('american', 'derrick')],
      ['pump-imperial', buildingSvg('imperial', 'pump')],
      ['beam-imperial', beamSvg('imperial')],
      ['tanks-weemoco', buildingSvg('weemoco', 'tanks')],
      ['refinery-supra', buildingSvg('supra', 'refinery')],
      ['hq2-arabian', buildingSvg('arabian', 'hq2')],
    ];
    void Promise.all(
      need.map(async ([k, svg]) => {
        if (this.textures.exists(k)) return;
        const c = await raster(svg);
        if (!this.textures.exists(k)) this.textures.addCanvas(k, c);
      }),
    ).then(() => {
      if (!this.scene.isActive()) return;
      const put = (k: string, x: number, y: number, size: number, par: number): Phaser.GameObjects.Image => {
        const o = this.add.image(X(x), Y(y), k).setOrigin(0.5, 1).setScale(size * s);
        this.layers.push({ o, x: o.x, y: o.y, k: par });
        return o;
      };
      put('t-sky', 960, 1080, 1, 0);
      put('t-far', 960, 1080, 1.02, 4);
      put('refinery-supra', 1500, 905, 0.78, 8);
      put('hq2-arabian', 1650, 912, 0.7, 8);
      put('wildcat', 330, 905, 0.72, 8);
      put('t-near', 960, 1080, 1.03, 10);
      put('tanks-weemoco', 1385, 990, 1.05, 14);
      put('pump-imperial', 1130, 1000, 1.05, 14);
      this.beam = put('beam-imperial', 1132, 1000 - 182 * 1.05 + 67, 1.05, 14);
      this.beam.setOrigin(0.5, 0.5).setY(Y(1000 - 182 * 1.05));
      this.layers[this.layers.length - 1]!.y = this.beam.y;
      const big = put('derrick-american', 1640, 1040, 1.65, 18);
      if (!this.textures.exists('dot')) return;
      this.gush(big, s, Boolean(data?.victory));
      const smoke = this.add.particles(X(1560), Y(905 - 300 * 0.78), 'dot', {
        lifespan: 5200,
        frequency: settings.motion === 'full' ? 260 : -1,
        speedY: { min: -34, max: -18 },
        speedX: { min: 8, max: 26 },
        scale: { start: 0.4 * s, end: 3.4 * s },
        alpha: { start: 0.28, end: 0 },
        tint: 0x3a2c24,
      });
      this.children.moveBelow(smoke, big);
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => (this.mx = p.x / w - 0.5));
  }

  private gush(big: Phaser.GameObjects.Image, s: number, victory: boolean): void {
    if (settings.motion !== 'full') return;
    const x = big.x - 10 * 1.65 * s;
    const y = big.y - 400 * 1.65 * s;
    this.add.particles(x, y, 'dot', {
      lifespan: 1900,
      frequency: 16,
      quantity: victory ? 4 : 2,
      speed: { min: 330 * s, max: (victory ? 760 : 520) * s },
      angle: { min: 255, max: 285 },
      gravityY: 640 * s,
      scale: { start: 0.5 * s, end: 0.95 * s },
      alpha: { start: 1, end: 0.35 },
      tint: 0x1b120c,
    });
    if (victory)
      this.add.particles(0, -20, 'dot', {
        x: { min: 0, max: this.scale.width },
        lifespan: 6000,
        frequency: 60,
        speedY: { min: 90 * s, max: 210 * s },
        speedX: { min: -20, max: 20 },
        scale: { min: 0.2 * s, max: 0.5 * s },
        tint: [0xffd257, 0xe8b23a, 0xfff0bf],
      });
  }

  override update(time: number): void {
    if (settings.motion !== 'full') return;
    if (this.beam) this.beam.rotation = Math.sin(time * 0.0017) * 0.2;
    for (const l of this.layers) l.o.x += (l.x - this.mx * l.k * 2 - l.o.x) * 0.06;
  }
}
