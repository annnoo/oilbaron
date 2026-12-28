import Phaser from 'phaser';
import { officeStage, structureFor } from '../art/buildings';
import { INK, livery } from '../art/palette';
import { paintTerrain } from '../art/terrain';
import { loadCommon, loadCompanies } from '../art/textures';
import { discardedSquares, formatCoord, key, mergerSpots, type CompanyId, type GameState, type MoveKind, type TileCoord } from '../game/rules';
import type { Step } from '../game/session';
import { settings } from '../game/settings';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface HandMark {
  at: TileCoord;
  kind: MoveKind;
}
export interface BoardEvents {
  click(at: TileCoord): void;
  double(at: TileCoord): void;
  hover(at: TileCoord | null, x: number, y: number): void;
  context(at: TileCoord, x: number, y: number): void;
}

interface Look {
  company: CompanyId | null;
  tex: string;
  hq: boolean;
}
interface CellView {
  look: Look;
  box: Phaser.GameObjects.Container;
  beam?: Phaser.GameObjects.Image;
  phase: number;
}

const hex = (c: string): number => parseInt(c.slice(1), 16);
const D = { terrain: 0, grid: 1, ground: 2, marks: 4, things: 10, ghost: 60, fx: 80 };

export class BoardScene extends Phaser.Scene {
  handlers: BoardEvents | null = null;
  private state: GameState | null = null;
  private area: Rect = { x: 0, y: 0, w: 100, h: 100 };
  private cell = 40;
  private ox = 0;
  private oy = 0;
  private terrain!: Phaser.GameObjects.Image;
  private grid!: Phaser.GameObjects.Graphics;
  private ground!: Phaser.GameObjects.Graphics;
  private rulers: Phaser.GameObjects.Text[] = [];
  private rulerHot = '';
  private views = new Map<string, CellView>();
  private owners = new Map<string, CompanyId | null>();
  private hq = new Map<CompanyId, string>();
  private marks: Phaser.GameObjects.Image[] = [];
  private spots: Phaser.GameObjects.Image[] = [];
  private crosses: Phaser.GameObjects.Image[] = [];
  private handMarks: HandMark[] = [];
  private ring!: Phaser.GameObjects.Image;
  private ghost!: Phaser.GameObjects.Image;
  private clouds: Phaser.GameObjects.Image[] = [];
  private smoke!: Phaser.GameObjects.Particles.ParticleEmitter;
  private dust!: Phaser.GameObjects.Particles.ParticleEmitter;
  private oil!: Phaser.GameObjects.Particles.ParticleEmitter;
  private smokeClock = 0;
  private lastTap = { k: '', t: 0 };
  private painted = '';
  ready: Promise<void> = Promise.resolve();

  constructor() {
    super('BoardScene');
  }

  create(): void {
    this.views.clear();
    this.rulers = [];
    this.marks = [];
    this.spots = [];
    this.crosses = [];
    this.clouds = [];
    this.painted = '';
    this.terrain = this.add.image(0, 0, '__DEFAULT').setOrigin(0).setDepth(D.terrain);
    this.grid = this.add.graphics().setDepth(D.grid);
    this.ground = this.add.graphics().setDepth(D.ground);
    this.ready = loadCommon(this.textures).then(() => {
      this.ring = this.add.image(0, 0, 'ring').setDepth(D.ghost + 1).setVisible(false);
      this.ghost = this.add.image(0, 0, 'wildcat').setOrigin(0.5, 1).setAlpha(0.72).setDepth(D.ghost).setVisible(false);
      const p = { emitting: false } as const;
      this.smoke = this.add
        .particles(0, 0, 'dot', { ...p, lifespan: 2600, speedY: { min: -26, max: -14 }, speedX: { min: 4, max: 16 }, scale: { start: 0.12, end: 0.75 }, alpha: { start: 0.32, end: 0 }, tint: 0x4d4238 })
        .setDepth(D.fx - 2);
      this.dust = this.add
        .particles(0, 0, 'dot', { ...p, lifespan: 620, speed: { min: 30, max: 150 }, angle: { min: 190, max: 350 }, gravityY: 160, scale: { start: 0.42, end: 0.9 }, alpha: { start: 0.55, end: 0 }, tint: 0xcaa877 })
        .setDepth(D.fx);
      this.oil = this.add
        .particles(0, 0, 'dot', { ...p, lifespan: 820, speed: { min: 260, max: 520 }, angle: { min: 258, max: 282 }, gravityY: 780, scale: { start: 0.42, end: 0.2 }, alpha: { start: 1, end: 0.7 }, tint: 0x1b120c })
        .setDepth(D.fx);
      for (let i = 0; i < 4; i++) this.clouds.push(this.add.image(0, 0, 'dot').setDepth(D.fx - 3).setAlpha(0.13).setTint(0x2a1c10));
      this.relayout();
    });
    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const at = this.at(p.x, p.y);
      this.input.setDefaultCursor(at ? 'pointer' : 'default');
      this.lightRulers(at);
      const d = this.dpr;
      this.handlers?.hover(at, p.x / d, p.y / d);
    });
    this.input.on('gameout', () => {
      this.lightRulers(null);
      this.handlers?.hover(null, 0, 0);
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const at = this.at(p.x, p.y);
      if (!at) return;
      const d = this.dpr;
      if (p.rightButtonDown()) {
        this.handlers?.context(at, p.x / d, p.y / d);
        return;
      }
      const k = key(at);
      const now = this.time.now;
      const twice = this.lastTap.k === k && now - this.lastTap.t < 380;
      this.lastTap = { k, t: now };
      if (twice) this.handlers?.double(at);
      else this.handlers?.click(at);
    });
  }

  private get dpr(): number {
    return (this.registry.get('dpr') as number) || 1;
  }
  private get lively(): boolean {
    return settings.motion === 'full';
  }

  /** Board area in CSS pixels, including room for the rulers. */
  setArea(r: Rect): void {
    this.area = r;
    this.relayout();
  }

  async attach(s: GameState): Promise<void> {
    await this.ready;
    await loadCompanies(this.textures, s.config.companies);
    this.hq.clear();
    this.handMarks = [];
    this.state = s;
    this.relayout();
  }

  private relayout(): void {
    if (!this.ring) return;
    const { width, height } = this.scale;
    const stamp = `${width}x${height}`;
    if (this.painted !== stamp) {
      this.painted = stamp;
      const c = document.createElement('canvas');
      paintTerrain(c, width, height);
      this.terrain.setTexture('__DEFAULT');
      if (this.textures.exists('terrain')) this.textures.remove('terrain');
      this.textures.addCanvas('terrain', c);
      this.terrain.setTexture('terrain');
      this.clouds.forEach((cl, i) => cl.setPosition((width * i) / 4, height * (0.2 + 0.22 * i)).setDisplaySize(height * 0.9, height * 0.42));
    }
    const s = this.state;
    if (!s) return;
    const d = this.dpr;
    const rows = s.config.boardRows;
    const cols = s.config.boardCols;
    const rx = this.area.x * d;
    const ry = this.area.y * d;
    const rw = this.area.w * d;
    const rh = this.area.h * d;
    this.cell = Math.floor(Math.min(rw / (cols + 1.1), rh / (rows + 1.35)));
    this.ox = Math.round(rx + (rw - this.cell * cols) / 2 + this.cell * 0.18);
    this.oy = Math.round(ry + (rh - this.cell * rows) / 2 + this.cell * 0.3);
    this.drawGrid();
    this.redraw();
  }

  private drawGrid(): void {
    const s = this.state!;
    const g = this.grid;
    const c = this.cell;
    const { boardRows: rows, boardCols: cols } = s.config;
    const w = c * cols;
    const h = c * rows;
    g.clear();
    const m = c * 0.12;
    g.fillStyle(0x2a1a10, 0.28).fillRoundedRect(this.ox - m + 3, this.oy - m + 6, w + 2 * m, h + 2 * m, m);
    g.fillStyle(0xfbeec6, 0.52).fillRoundedRect(this.ox - m, this.oy - m, w + 2 * m, h + 2 * m, m);
    for (let r = 0; r < rows; r++)
      for (let k = 0; k < cols; k++) if ((r + k) % 2 === 0) g.fillStyle(0x8a6330, 0.1).fillRect(this.ox + k * c, this.oy + r * c, c, c);
    const t = Math.max(1, c * 0.022);
    g.lineStyle(t, 0x5b3a1c, 0.42);
    for (let r = 1; r < rows; r++) g.lineBetween(this.ox, this.oy + r * c, this.ox + w, this.oy + r * c);
    for (let k = 1; k < cols; k++) g.lineBetween(this.ox + k * c, this.oy, this.ox + k * c, this.oy + h);
    // survey stakes on the parcel corners
    g.fillStyle(0x4a2c14, 0.6);
    for (let r = 1; r < rows; r++) for (let k = 1; k < cols; k++) g.fillCircle(this.ox + k * c, this.oy + r * c, t * 1.6);
    g.lineStyle(t * 4, 0x3a2412, 1).strokeRoundedRect(this.ox - m, this.oy - m, w + 2 * m, h + 2 * m, m);
    g.lineStyle(t * 1.4, 0xd9a94e, 1).strokeRoundedRect(this.ox - m, this.oy - m, w + 2 * m, h + 2 * m, m);

    this.rulers.forEach((x) => x.destroy());
    this.rulers = [];
    const part = (row: number, col: number): string[] => formatCoord({ row, col }).match(/[A-Za-z]+|\d+/g) ?? [];
    const base = part(0, 0);
    const rowIdx = part(1, 0)[0] !== base[0] ? 0 : 1;
    const mk = (x: number, y: number, txt: string, name: string): void => {
      const o = this.add
        .text(x, y, txt, { fontFamily: '"Zilla Slab", serif', fontStyle: '700', fontSize: `${Math.max(9, Math.round(c * 0.34))}px`, color: '#fff3d0' })
        .setOrigin(0.5)
        .setStroke(INK, Math.max(2, c * 0.09))
        .setDepth(D.grid);
      o.name = name;
      this.rulers.push(o);
    };
    for (let k = 0; k < cols; k++) mk(this.ox + (k + 0.5) * c, this.oy - c * 0.4, part(0, k)[1 - rowIdx] ?? '', `c${k}`);
    for (let r = 0; r < rows; r++) mk(this.ox - c * 0.42, this.oy + (r + 0.5) * c, part(r, 0)[rowIdx] ?? '', `r${r}`);
    this.rulerHot = '';
  }

  private lightRulers(at: TileCoord | null): void {
    const k = at ? key(at) : '';
    if (k === this.rulerHot) return;
    this.rulerHot = k;
    for (const r of this.rulers) r.setColor(at && (r.name === `r${at.row}` || r.name === `c${at.col}`) ? '#ffd257' : '#fff3d0');
  }

  private at(x: number, y: number): TileCoord | null {
    const s = this.state;
    if (!s) return null;
    const col = Math.floor((x - this.ox) / this.cell);
    const row = Math.floor((y - this.oy) / this.cell);
    return row >= 0 && col >= 0 && row < s.config.boardRows && col < s.config.boardCols ? { row, col } : null;
  }
  cellFromClient(x: number, y: number): TileCoord | null {
    return this.at(x * this.dpr, y * this.dpr);
  }
  /** Square in CSS pixels. */
  cellRect(at: TileCoord): Rect {
    const d = this.dpr;
    return { x: (this.ox + at.col * this.cell) / d, y: (this.oy + at.row * this.cell) / d, w: this.cell / d, h: this.cell / d };
  }

  /* ---------- what stands where ---------- */

  private looks(s: GameState): Map<string, Look> {
    const cells = new Map<CompanyId, TileCoord[]>();
    const out = new Map<string, Look>();
    s.board.forEach((r, row) =>
      r.forEach((c, col) => {
        if (c.type === 'company') cells.set(c.companyId, [...(cells.get(c.companyId) ?? []), { row, col }]);
        else if (c.type === 'unincorporated') out.set(`${row},${col}`, { company: null, tex: 'wildcat', hq: false });
      }),
    );
    for (const id of [...this.hq.keys()]) if (!cells.has(id)) this.hq.delete(id);
    for (const [id, list] of cells) {
      let head = this.hq.get(id);
      if (!head || !list.some((t) => key(t) === head)) {
        const cost = (t: TileCoord): number => list.reduce((n, o) => n + Math.abs(o.row - t.row) + Math.abs(o.col - t.col), 0);
        head = key([...list].sort((a, b) => cost(a) - cost(b))[0]!);
        this.hq.set(id, head);
      }
      for (const t of list) {
        const isHq = key(t) === head;
        out.set(key(t), {
          company: id,
          hq: isHq,
          tex: isHq ? `hq${officeStage(list.length)}-${id}` : `${structureFor(t.row * 3 + t.col * 2, list.length, t.row * 7 + t.col * 13)}-${id}`,
        });
      }
    }
    return out;
  }

  private center(at: TileCoord): [number, number] {
    return [this.ox + (at.col + 0.5) * this.cell, this.oy + (at.row + 1) * this.cell];
  }

  private build(at: TileCoord, look: Look): CellView {
    const c = this.cell;
    const [x, y] = this.center(at);
    const box = this.add.container(x, y).setDepth(D.things + at.row + (look.hq ? 0.5 : 0));
    const small = this.tiny;
    const view: CellView = { look, box, phase: at.row * 1.7 + at.col * 2.3 };
    if (!small || !look.company) {
      box.add(this.add.image(0, c * 0.03, look.tex).setOrigin(0.5, 1).setScale((c / 256) * (look.hq ? 1.06 : 0.94)));
      if (look.tex.startsWith('pump-')) {
        const k = (c / 256) * 0.94;
        view.beam = this.add.image(2 * k, -182 * k, `beam-${look.company}`).setScale(k);
        box.add(view.beam);
      }
    }
    if (look.company && (small || !look.hq)) {
      const size = small ? c * 0.84 : c * 0.5;
      box.add(this.add.image(small ? 0 : -c * 0.23, small ? -c / 2 : -c * 0.24, `emblem-${look.company}`).setDisplaySize(size, size));
    }
    return view;
  }

  /** Show a position at once, without animation. */
  show(s: GameState): void {
    this.state = s;
    if (this.ring) this.redraw();
  }

  private redraw(): void {
    const s = this.state!;
    this.tweens.killAll();
    this.views.forEach((v) => v.box.destroy());
    this.views.clear();
    this.owners.clear();
    for (const [k, look] of this.looks(s)) {
      const [row, col] = k.split(',').map(Number);
      this.views.set(k, this.build({ row: row!, col: col! }, look));
      this.owners.set(k, look.company);
    }
    this.paintGround();
    this.drawMarks();
  }

  private paintGround(): void {
    const g = this.ground;
    const c = this.cell;
    g.clear();
    for (const [k, id] of this.owners) {
      const [r, q] = k.split(',').map(Number) as [number, number];
      const x = this.ox + q * c;
      const y = this.oy + r * c;
      if (!id) {
        g.fillStyle(0x7a5330, 0.42).fillRoundedRect(x + c * 0.07, y + c * 0.07, c * 0.86, c * 0.86, c * 0.16);
        continue;
      }
      const l = livery(id);
      g.fillStyle(hex(l.light), 0.94).fillRect(x, y, c, c);
      g.fillStyle(hex(l.main), 0.22).fillRect(x, y + c * 0.55, c, c * 0.45);
    }
    const edge = (width: number, inset: number, color: (id: string) => number): void => {
      for (const [k, id] of this.owners) {
        if (!id) continue;
        const [r, q] = k.split(',').map(Number) as [number, number];
        const x = this.ox + q * c;
        const y = this.oy + r * c;
        const same = (dr: number, dq: number): boolean => this.owners.get(`${r + dr},${q + dq}`) === id;
        const n = same(-1, 0);
        const so = same(1, 0);
        const w = same(0, -1);
        const e = same(0, 1);
        const x0 = x + (w ? 0 : inset);
        const x1 = x + c - (e ? 0 : inset);
        const y0 = y + (n ? 0 : inset);
        const y1 = y + c - (so ? 0 : inset);
        g.fillStyle(color(id), 1);
        const h = width / 2;
        if (!n) g.fillRect(x0 - h, y + inset - h, x1 - x0 + width, width);
        if (!so) g.fillRect(x0 - h, y + c - inset - h, x1 - x0 + width, width);
        if (!w) g.fillRect(x + inset - h, y0 - h, width, y1 - y0 + width);
        if (!e) g.fillRect(x + c - inset - h, y0 - h, width, y1 - y0 + width);
      }
    };
    edge(c * 0.12, c * 0.09, (id) => hex(livery(id).main));
    edge(c * 0.05, c * 0.025, (id) => hex(livery(id).dark));
  }

  /* ---------- hand markers, selection, merger watch ---------- */

  setMarks(marks: HandMark[]): void {
    this.handMarks = marks;
    this.drawMarks();
  }

  drawMarks(): void {
    if (!this.ring || !this.state) return;
    [...this.marks, ...this.spots, ...this.crosses].forEach((m) => m.destroy());
    this.marks = [];
    this.spots = [];
    this.crosses = [];
    const c = this.cell;
    const mine = new Set(this.handMarks.map((m) => key(m.at)));
    const put = (at: TileCoord, tex: string, size: number, depth: number): Phaser.GameObjects.Image => {
      const [x, y] = this.center(at);
      return this.add.image(x, y - c / 2, tex).setDisplaySize(c * size, c * size).setDepth(depth);
    };
    if (settings.showDiscarded) for (const t of discardedSquares(this.state)) if (!mine.has(key(t))) this.crosses.push(put(t, 'discarded', 0.7, D.marks));
    if (settings.mergerWatch)
      for (const m of mergerSpots(this.state)) if (!m.blocked && !mine.has(key(m.at))) this.spots.push(put(m.at, 'spot', 0.5, D.marks).setAlpha(0.8));
    for (const m of this.handMarks) this.marks.push(put(m.at, `mark-${m.kind}`, this.markSize, D.marks + 1));
  }

  select(at: TileCoord | null, legal: boolean, company: CompanyId | null = null): void {
    if (!this.ring) return;
    if (!at) {
      this.ring.setVisible(false);
      this.ghost.setVisible(false);
      return;
    }
    const c = this.cell;
    const [x, y] = this.center(at);
    this.ring.setPosition(x, y - c / 2).setDisplaySize(c * (this.tiny ? 1.5 : 1.12), c * (this.tiny ? 1.5 : 1.12)).setTint(legal ? 0xffffff : 0xb0a090).setVisible(true);
    this.ghost
      .setTexture(company ? `derrick-${company}` : 'wildcat')
      .setPosition(x, y + c * 0.03)
      .setScale((c / 256) * 0.94)
      .setVisible(legal && !this.tiny);
  }

  /* ---------- animation ---------- */

  /** On very large fields the squares are too small for buildings. */
  private get tiny(): boolean {
    return this.cell / this.dpr < 27;
  }
  private get markSize(): number {
    return this.tiny ? 1 : 0.7;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => (ms <= 0 ? r() : setTimeout(r, ms)));
  }

  private pop(at: TileCoord, look: Look, drop: boolean, ms: number): void {
    const k = key(at);
    this.views.get(k)?.box.destroy();
    const v = this.build(at, look);
    this.views.set(k, v);
    if (!this.lively || ms <= 0) return;
    const y = v.box.y;
    if (drop) {
      v.box.setY(y - this.cell * 5).setAlpha(0);
      this.tweens.add({ targets: v.box, alpha: 1, duration: ms * 0.3 });
      this.tweens.add({ targets: v.box, y, duration: ms, ease: 'Bounce.easeOut' });
    } else {
      v.box.setScale(0.7, 0.2);
      this.tweens.add({ targets: v.box, scaleX: 1, scaleY: 1, duration: ms, ease: 'Back.easeOut' });
    }
  }

  private puff(at: TileCoord, n: number): void {
    if (!this.lively) return;
    const [x, y] = this.center(at);
    this.dust.explode(n, x, y - this.cell * 0.08);
  }
  gusher(at: TileCoord): void {
    if (!this.lively) return;
    const [x, y] = this.center(at);
    for (let i = 0; i < 14; i++) this.time.delayedCall(i * 55, () => this.oil.explode(7, x, y - this.cell));
  }
  shake(power: number): void {
    if (this.lively) this.cameras.main.shake(180, power);
  }

  /** Animate from the position on screen to the one after a step. `pace` 0 means at once. */
  async animate(step: Step, pace: number, sound: { thud(): void; tick(i: number): void }): Promise<void> {
    const next = step.next;
    this.state = next;
    const looks = this.looks(next);
    const origin = step.placed ?? step.prev.pendingMerger?.coord ?? null;
    const changed: { at: TileCoord; look: Look }[] = [];
    for (const [k, look] of looks) {
      const old = this.views.get(k);
      if (old && old.look.tex === look.tex && old.look.company === look.company) continue;
      const [row, col] = k.split(',').map(Number) as [number, number];
      changed.push({ at: { row, col }, look });
    }
    if (pace <= 0) {
      this.redraw();
      return;
    }
    if (step.placed) {
      const i = changed.findIndex((c) => key(c.at) === key(step.placed!));
      if (i >= 0) {
        const [c] = changed.splice(i, 1);
        this.owners.set(key(c!.at), c!.look.company);
        this.paintGround();
        this.drawMarks();
        this.pop(c!.at, c!.look, true, 420 * pace);
        await this.wait(this.lively ? 150 * pace : 0);
        sound.thud();
        this.puff(c!.at, 16);
        this.shake(0.0035);
        await this.wait(280 * pace);
      }
    }
    const dist = (t: TileCoord): number => (origin ? Math.abs(t.row - origin.row) + Math.abs(t.col - origin.col) : 0);
    changed.sort((a, b) => dist(a.at) - dist(b.at));
    const gap = Math.min(90, 1100 / Math.max(1, changed.length)) * pace;
    let i = 0;
    for (const c of changed) {
      const flips = this.owners.get(key(c.at)) !== c.look.company;
      this.owners.set(key(c.at), c.look.company);
      if (flips) this.paintGround();
      this.pop(c.at, c.look, false, 260 * pace);
      if (flips) {
        sound.tick(i++);
        this.puff(c.at, 4);
      }
      await this.wait(gap);
    }
    // Views that vanished (never happens under normal rules, but a corrected engine may clear squares).
    for (const [k, v] of this.views)
      if (!looks.has(k)) {
        v.box.destroy();
        this.views.delete(k);
        this.owners.delete(k);
      }
    this.paintGround();
    this.drawMarks();
    if (changed.length) await this.wait(180 * pace);
  }

  override update(time: number, delta: number): void {
    if (!this.lively || !this.ring) return;
    for (const v of this.views.values()) if (v.beam) v.beam.rotation = Math.sin(time * 0.0021 + v.phase) * 0.2;
    if (this.ring.visible) {
      this.ring.setAlpha(0.72 + 0.28 * Math.sin(time * 0.006));
      this.ghost.setAlpha(0.62 + 0.14 * Math.sin(time * 0.006));
    }
    this.marks.forEach((m, i) => m.setScale((this.cell / 128) * (this.markSize + 0.025 * Math.sin(time * 0.004 + i))));
    const w = this.scale.width;
    this.clouds.forEach((c, i) => {
      c.x += delta * 0.006 * (1 + i * 0.2);
      if (c.x - c.displayWidth / 2 > w) c.x = -c.displayWidth / 2;
    });
    this.smokeClock += delta;
    if (this.smokeClock > 420) {
      this.smokeClock = 0;
      for (const v of this.views.values())
        if (v.look.tex.startsWith('refinery-') && Math.random() < 0.6) this.smoke.emitParticleAt(v.box.x + this.cell * 0.34, v.box.y - this.cell * 1.18, 1);
    }
  }
}
