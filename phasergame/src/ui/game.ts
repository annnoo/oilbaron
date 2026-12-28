import type { BoardScene, HandMark } from '../scenes/BoardScene';
import { soundEffects as sfx } from '../assets/audio';
import { livery, seatColor } from '../art/palette';
import {
  activeCompanies, activePlayer, blankTargets, canDiscard, canPlay, companyName, decider, def, defs, discardAction, dividend, emptyHanded, formatCoord,
  joinNames, maxBuy, mergerSpots, money, num, placeAction, previewMove, price, priceAt, ranking, rankOf, rate, sameTile, short, shareholders, worth,
  type CompanyId, type GameAction, type GameState, type MoveKind, type MovePreview, type PlayerState, type TileCoord,
} from '../game/rules';
import { Session, speak, type LogEntry, type Step } from '../game/session';
import { PACE, setSetting, settings, type Speed } from '../game/settings';
import { LESSONS, lesson, type Lesson } from '../game/tutorial';
import { button, confirmBox, emblem, glyphIcon, h, hat, kindIcon, modalOpen, playerHat, seatOf, segmented, toast } from './dom';
import { disposeDialog, foundingDialog, handover, mergerReport, tradeDialog } from './dialogs';
import { companyInfo, warRoom } from './stats';

const KIND_WORD: Record<MoveKind, string> = { lone: 'Lone well', grow: 'Grow', found: 'New firm', merge: 'Merger', blocked: 'Blocked' };

export interface GameScreenHooks {
  menu(): void;
  help(): void;
  over(s: GameState, worths: number[][], log: LogEntry[]): void;
  autosave(session: Session): void;
}
export interface GameOptions {
  tutorial?: boolean;
  hideAfterPlacement: boolean;
}

/** Which company would go under if these merged, cheapest first. */
function takeover(s: GameState, [low, next]: CompanyId[]): string {
  if (price(s, low!) === price(s, next!)) return 'Their shares cost the same, so either could go under.';
  return `${companyName(s, low!)} has the lower share price and would go under. Its largest owners collect a bonus.`;
}

/** The playing screen: panels around the board, and the conversation with the session. */
export class GameScreen {
  readonly el: HTMLElement;
  session!: Session;
  private top = h('div', { class: 'top' });
  private left = h('div', { class: 'left' });
  private field = h('div', { class: 'field', id: 'field' });
  private right = h('div', { class: 'right paper' });
  private tray = h('div', { class: 'tray' });
  private fx = h('div', { class: 'fx' });
  private sel: { tile: TileCoord; at: TileCoord | null } | null = null;
  private hoverChit: TileCoord | null = null;
  private previews = new Map<string, MovePreview>();
  private viewer: string | null = null;
  private hidden = false;
  private rushing = false;
  private saying: { who: PlayerState; text: string; companies: CompanyId[] } | null = null;
  private tutorial: boolean;
  private taught = '';
  private shown = new Map<string, number>();
  private promptUp: { close(): void } | null = null;
  private inspected: TileCoord | null = null;
  hide: boolean;

  constructor(
    private board: BoardScene,
    private hooks: GameScreenHooks,
    private opts: GameOptions,
  ) {
    this.tutorial = Boolean(opts.tutorial);
    this.hide = opts.hideAfterPlacement;
    this.el = h('div', { class: 'game' }, this.top, this.left, this.field, this.right, this.tray, this.fx);
    board.handlers = {
      click: (at) => this.clickCell(at),
      double: (at) => this.doubleCell(at),
      hover: (at, x, y) => this.hoverCell(at, x, y),
      context: (at, x, y) => this.cellMenu(at, x, y),
    };
  }

  get s(): GameState {
    return this.session.state;
  }
  get isTutorial(): boolean {
    return this.tutorial;
  }
  private get myTurn(): boolean {
    return !this.session.busy && !activePlayer(this.s).isAi && this.s.phase !== 'game_over';
  }
  private get me(): PlayerState {
    return activePlayer(this.s);
  }
  /** Whose secrets may be on screen: the person acting, or the only person playing. */
  private get handOwner(): PlayerState | null {
    if (this.session.humans === 1) return this.s.players.find((p) => !p.isAi)!;
    const p = this.me;
    return !p.isAi && p.id === this.viewer ? p : null;
  }

  async start(session: Session): Promise<void> {
    this.session = session;
    await this.board.attach(session.state);
    this.layout();
    this.render();
    void session.run();
  }

  layout(): void {
    const r = this.field.getBoundingClientRect();
    if (r.width > 10) this.board.setArea({ x: r.x, y: r.y, w: r.width, h: r.height });
    if (this.session) this.showSelection();
  }

  destroy(): void {
    this.session.closed = true;
    this.board.handlers = null;
    this.promptUp?.close();
  }

  /* ---------- session hooks ---------- */

  private pace(): number {
    return this.rushing ? 0 : PACE[settings.speed];
  }
  private pause(ms: number): Promise<void> {
    const t = ms * this.pace();
    if (t <= 0) return new Promise((r) => setTimeout(r, 0));
    return new Promise((resolve) => {
      const t0 = performance.now();
      const poll = (): void => {
        if (this.session.closed || this.rushing || performance.now() - t0 >= t) resolve();
        else setTimeout(poll, 40);
      };
      poll();
    });
  }
  private async untilResumed(): Promise<void> {
    while (modalOpen() && !this.session.closed) await new Promise((r) => setTimeout(r, 80));
  }

  async thinking(p: PlayerState, a: GameAction | null): Promise<void> {
    await this.untilResumed();
    if (a?.type === 'PLACE_TILE' || a?.type === 'PLACE_BLANK_TILE') {
      this.saying = { who: p, text: 'is choosing a chit …', companies: [] };
      this.render();
      await this.pause(650);
    } else if (a?.type === 'BUY_SHARES' || a?.type === 'CHOOSE_FOUNDED_COMPANY') await this.pause(350);
  }

  async present(st: Step): Promise<void> {
    const human = !st.actor.isAi;
    const pace = human ? Math.max(this.rushing ? 0 : 0.8, this.pace()) : this.pace();
    const isAiLine = !human || st.entries.length > 0;
    if (isAiLine && st.entries.length) {
      const e = st.entries[0]!;
      const who = st.next.players.find((p) => p.id === (e.playerId ?? st.actor.id))!;
      this.saying = { who, text: e.text, companies: e.companies };
    }
    if (st.placed) {
      this.sel = null;
      this.board.select(null, true);
    }
    this.previews.clear();
    if (st.mergers.length && pace > 0) {
      sfx.mergerAlert();
      const m = st.mergers[0]!;
      this.banner(`${companyName(st.next, m.survivingCompanyId)}`, `takes over ${companyName(st.next, m.defunctCompanyId)}`, m.survivingCompanyId);
    }
    if (st.founded && pace > 0) {
      sfx.foundCompany();
      this.banner(companyName(st.next, st.founded), `founded by ${st.actor.name === 'You' ? 'you' : st.actor.name}`, st.founded);
      const at = this.findCell(st.next, st.founded);
      if (at) this.board.gusher(at);
    }
    this.renderPanels(st.next);
    await this.board.animate(st, pace, { thud: () => sfx.thud(), tick: (i) => sfx.tick(i) });
    if (this.session.closed) return;
    if (pace > 0) {
      for (const p of st.prices) this.floatPrice(st.next, p.company, p.to - p.from);
      if (st.prices.some((p) => p.to > p.from)) sfx.priceUp();
      if (st.dividend && !st.next.players[seatOf(st.next, st.dividend.playerId)]!.isAi) sfx.coins();
      if (st.action?.type === 'BUY_SHARES' || st.action?.type === 'SELL_SHARES' || st.action?.type === 'SELL_ALL_SHARES') sfx.cashChime();
      if (st.discarded) sfx.paper();
    }
    if (st.placed && human && this.hide) this.hidden = true;
    if (st.mergers.length && (this.pace() > 0 || !decider(st.next).isAi || human)) {
      this.render();
      for (const m of st.mergers) if (!this.session.closed) await mergerReport(st.next, m);
    }
    this.renderPanels(st.next);
    if (!human) {
      const read = st.action?.type === 'END_TURN' ? (st.dividend ? 350 : 150) : st.entries.length ? 1150 : 200;
      await this.pause(read);
    }
  }

  prompt(): void {
    const s = this.s;
    this.rushing = false;
    this.previews.clear();
    this.hooks.autosave(this.session);
    const who = decider(s);
    const go = (): void => {
      if (this.session.closed) return;
      const fresh = s.phase === 'place_tile' && this.taught !== `${this.session.round}-${s.activePlayerIndex}`;
      if (fresh) {
        this.taught = `${this.session.round}-${s.activePlayerIndex}`;
        this.hidden = false;
        this.saying = null;
        if (this.session.log.length) {
          sfx.yourTurn();
          const pay = s.lastDividendPayout?.playerId === who.id ? s.lastDividendPayout.totalDividend : 0;
          this.banner(this.session.humans > 1 ? `${who.name}, your turn` : 'Your turn', pay >= 0.005 ? `Dividends: ${money(pay)}` : 'Place a chit', null, seatOf(s, who.id), true);
        }
      }
      if (who.id === this.me.id) this.saying = null;
      this.render();
      this.askPhase();
    };
    if (this.session.humans > 1 && this.viewer !== who.id) {
      this.viewer = null;
      this.render();
      this.promptUp = handover(s, who, () => {
        this.viewer = who.id;
        go();
      });
    } else {
      this.viewer = who.id;
      go();
    }
  }

  /** Decisions that cannot be postponed open their dialog by themselves. */
  private askPhase(): void {
    const s = this.s;
    const act = (a: GameAction): void => void this.session.act(a);
    this.promptUp = null;
    if (s.phase === 'choose_founding_company')
      this.promptUp = foundingDialog(s, this.lessonNow(), (companyId) => act({ type: 'CHOOSE_FOUNDED_COMPANY', companyId }));
    else if (s.phase === 'dispose_merger_shares')
      this.promptUp = disposeDialog(s, this.lessonNow(), (choices) => act({ type: 'DISPOSE_MERGER_SHARES', choices }));
  }

  /* ---------- lessons ---------- */

  private lessonNow(): Lesson | null {
    if (!this.tutorial) return null;
    const l = lesson(this.s);
    return l.id === 'done' ? null : l;
  }
  endTutorial(): void {
    this.tutorial = false;
    this.session.script = null;
    this.render();
  }

  /* ---------- selecting and playing chits ---------- */

  private previewOf(tile: TileCoord, at: TileCoord): MovePreview {
    const k = `${tile.row},${tile.col},${tile.isBlank ? 'b' : ''}>${at.row},${at.col}`;
    let p = this.previews.get(k);
    if (!p) this.previews.set(k, (p = previewMove(this.s, tile, at)));
    return p;
  }
  private kindOf(t: TileCoord): MoveKind | null {
    if (this.s.phase !== 'place_tile' || !this.myTurn) return null;
    if (t.isBlank) return canPlay(this.s, t) ? 'lone' : 'blocked';
    return this.previewOf(t, t).kind;
  }

  pick(tile: TileCoord | null, at: TileCoord | null = tile && !tile.isBlank ? tile : null): void {
    if (!this.myTurn || this.s.phase !== 'place_tile') return;
    if (tile) {
      const l = this.lessonNow();
      if (l?.chit && !sameTile(tile, l.chit)) toast(`Look around freely. For this lesson, place the glowing chit ${formatCoord(l.chit)}.`);
      sfx.select();
    }
    this.sel = tile ? { tile, at } : null;
    this.renderTray();
    this.showSelection();
  }

  private showSelection(): void {
    const s = this.sel ?? (this.hoverChit && !this.hoverChit.isBlank ? { tile: this.hoverChit, at: this.hoverChit } : null);
    if (!s?.at || !this.myTurn || this.s.phase !== 'place_tile') {
      this.board.select(null, true);
      return;
    }
    const p = this.previewOf(s.tile, s.at);
    this.board.select(s.at, p.kind !== 'blocked', p.kind === 'grow' ? p.company! : p.kind === 'merge' ? (p.survivor ?? null) : null);
  }

  place(tile = this.sel?.tile, at = this.sel?.at ?? undefined): void {
    if (!this.myTurn) return;
    if (this.s.phase !== 'place_tile') {
      toast('You have already placed or discarded a chit this turn.', 'warn');
      return;
    }
    if (!tile) {
      toast('Pick one of your chits first.', 'warn');
      return;
    }
    if (!at) {
      toast('A blank can go on any free square. Click the square you want.', 'warn');
      return;
    }
    const l = this.lessonNow();
    if (l?.chit && !sameTile(tile, l.chit)) {
      sfx.refuse();
      toast(`For this lesson, place ${formatCoord(l.chit)}. You can skip the lessons at any time.`, 'warn');
      return;
    }
    const p = this.previewOf(tile, at);
    if (p.kind === 'blocked') {
      sfx.refuse();
      toast(p.reason!, 'warn');
      return;
    }
    void this.session.act(placeAction(tile, at));
  }

  discard(): void {
    if (!this.myTurn) return;
    const t = this.sel?.tile;
    if (this.s.phase !== 'place_tile') toast('You have already placed or discarded a chit this turn.', 'warn');
    else if (!t) toast('Pick the chit you want to discard first.', 'warn');
    else if (this.lessonNow()?.chit) toast('Discarding comes later. Place the glowing chit for this lesson.', 'warn');
    else if (canDiscard(this.s, t)) {
      this.sel = null;
      this.board.select(null, true);
      void this.session.act(discardAction(t));
    }
  }
  endTurn(): void {
    if (!this.myTurn) return;
    if (this.s.phase !== 'buy_shares' && !emptyHanded(this.s)) {
      sfx.refuse();
      toast('Place or discard a chit before you end your turn.', 'warn');
      return;
    }
    const l = this.lessonNow();
    if (l && (l.id === 'buy' || l.id === 'buyrival') && !this.boughtNow() && l.company && maxBuy(this.s, l.company) > 0) {
      this.trade(l.company);
      return;
    }
    if (l?.id === 'after') {
      this.tutorial = false;
      this.session.script = null;
    }
    void this.session.act({ type: 'END_TURN' });
  }
  private boughtNow(): boolean {
    const hist = this.s.history;
    for (let i = hist.length - 1; i >= 0; i--) {
      if (hist[i]!.type === 'END_TURN') return false;
      if (hist[i]!.type === 'BUY_SHARES') return true;
    }
    return false;
  }

  trade(id?: CompanyId): void {
    if (!this.myTurn) return;
    if (this.s.phase !== 'buy_shares') {
      sfx.refuse();
      toast('Place or discard a chit first. Then the share market opens.', 'warn');
      return;
    }
    if (!activeCompanies(this.s).length) {
      toast('There is no company on the field yet, so there are no shares to trade.', 'warn');
      return;
    }
    tradeDialog(() => this.s, id ?? null, (a) => this.session.act(a));
  }
  sellAll(): void {
    if (!this.myTurn || this.s.phase !== 'buy_shares') return void toast('Place or discard a chit first. Then you can sell.', 'warn');
    const own = activeCompanies(this.s).filter((d) => (this.me.shares[d.id] ?? 0) > 0);
    if (!own.length) return void toast('You own no shares that can be sold right now.', 'warn');
    const sum = own.reduce((n, d) => n + (this.me.shares[d.id] ?? 0) * price(this.s, d.id), 0);
    confirmBox('Sell all your shares?', `You would sell every share you own in ${joinNames(own.map((d) => d.name))} for ${money(sum)}.`, `Sell for ${money(sum)}`, () => void this.session.act({ type: 'SELL_ALL_SHARES' }));
  }

  toggleHand(): void {
    this.hidden = !this.hidden;
    this.render();
  }
  skip(): void {
    if (this.session.busy) this.rushing = true;
  }

  private clickCell(at: TileCoord): void {
    if (modalOpen()) return;
    const cell = this.s.board[at.row]![at.col]!;
    if (this.myTurn && this.s.phase === 'place_tile') {
      const hand = this.hidden ? [] : this.me.hand;
      const t = hand.find((x) => !x.isBlank && x.row === at.row && x.col === at.col);
      if (this.sel?.tile.isBlank && cell.type !== 'company') {
        const again = this.sel.at && this.sel.at.row === at.row && this.sel.at.col === at.col;
        if (again) this.place();
        else this.pick(this.sel.tile, at);
        return;
      }
      if (t) {
        if (this.sel && sameTile(this.sel.tile, t)) this.place();
        else this.pick(t);
        return;
      }
      if (cell.type === 'empty') toast(`You do not hold the chit for ${formatCoord(at)}. The squares of your chits carry a paper tag.`);
    }
    if (cell.type === 'company') {
      if (this.myTurn && this.s.phase === 'buy_shares') this.trade(cell.companyId);
      else this.inspected = at;
    }
  }
  private doubleCell(at: TileCoord): void {
    if (modalOpen()) return;
    const cell = this.s.board[at.row]![at.col]!;
    if (cell.type === 'company') this.trade(cell.companyId);
  }

  private hoverCell(at: TileCoord | null, x: number, y: number): void {
    const tip = document.getElementById('tip')!;
    if (!at || modalOpen()) {
      tip.className = '';
      return;
    }
    const s = this.s;
    const c = s.board[at.row]![at.col]!;
    let body: (Node | string)[] | null = null;
    if (c.type === 'company') {
      const id = c.companyId;
      const top = shareholders(s, id);
      body = [h('b', null, companyName(s, id)), h('div', null, `${s.companies[id]!.size} wells · ${rate(price(s, id))} per share`), h('div', null, top.length ? `Largest owner: ${top[0]!.name} (${num(top[0]!.shares[id]!)})` : 'Nobody owns shares')];
    } else if (c.type === 'unincorporated') body = [h('b', null, `Lone well ${formatCoord(at)}`), h('div', null, 'Belongs to nobody until a neighbour is drilled.')];
    else if (c.type === 'discarded') body = [h('b', null, `${formatCoord(at)}: given up`), h('div', null, 'Its chit was discarded. Nobody can drill here any more', s.config.allowBlanks ? ', except with a blank.' : '.')];
    else {
      const spot = mergerSpots(s).find((m) => m.at.row === at.row && m.at.col === at.col);
      if (spot) body = [h('b', null, `${formatCoord(at)}: merger square`), h('div', null, `${joinNames(spot.companies.map((i) => companyName(s, i)))} would merge if somebody drills here. ${takeover(s, spot.companies)}`)];
    }
    if (!body) {
      tip.className = '';
      return;
    }
    tip.replaceChildren(...body);
    tip.className = 'show';
    const w = tip.offsetWidth;
    const hh = tip.offsetHeight;
    tip.style.left = `${Math.min(innerWidth - w - 8, x + 16)}px`;
    tip.style.top = `${y + hh + 24 > innerHeight ? y - hh - 12 : y + 18}px`;
  }

  private cellMenu(at: TileCoord, x: number, y: number): void {
    const c = this.s.board[at.row]![at.col]!;
    if (c.type !== 'company' || modalOpen()) return;
    const id = c.companyId;
    document.querySelector('.popup')?.remove();
    const shut = (): void => pop.remove();
    const item = (t: string, f: () => void, off = false): HTMLElement => h('button', { type: 'button', disabled: off, onclick: () => { shut(); f(); } }, t);
    const pop = h(
      'div',
      { class: 'popup paper', style: `left:${Math.min(x, innerWidth - 230)}px;top:${Math.min(y, innerHeight - 190)}px` },
      h('div', { class: 'popup-h' }, emblem(id), companyName(this.s, id)),
      item('Buy or sell shares', () => this.trade(id), !(this.myTurn && this.s.phase === 'buy_shares')),
      item('Share holdings', () => warRoom(this.session, 'holdings', id)),
      item('Company statistics', () => companyInfo(this.s, id)),
    );
    document.body.append(pop);
    setTimeout(() => addEventListener('pointerdown', (e) => !pop.contains(e.target as Node) && shut(), { once: true }));
  }

  /* ---------- keyboard ---------- */

  key(e: KeyboardEvent): boolean {
    const s = this.s;
    const hand = this.handOwner && !this.hidden ? this.handOwner.hand : [];
    const move = (d: number): void => {
      if (!hand.length || s.phase !== 'place_tile' || !this.myTurn) return;
      const i = this.sel ? hand.findIndex((t) => sameTile(t, this.sel!.tile)) : d > 0 ? -1 : 0;
      this.pick(hand[(i + d + hand.length) % hand.length]!);
    };
    const nudge = (dr: number, dc: number): boolean => {
      if (!this.sel?.tile.isBlank) return false;
      const spots = blankTargets(s, this.sel.tile);
      const a = this.sel.at ?? spots[0] ?? { row: 0, col: 0 };
      const row = (a.row + dr + s.config.boardRows) % s.config.boardRows;
      const col = (a.col + dc + s.config.boardCols) % s.config.boardCols;
      this.pick(this.sel.tile, { row, col });
      return true;
    };
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    switch (k) {
      case 'ArrowRight': if (!nudge(0, 1)) move(1); return true;
      case 'ArrowLeft': if (!nudge(0, -1)) move(-1); return true;
      case 'ArrowDown': return nudge(1, 0);
      case 'ArrowUp': return nudge(-1, 0);
      case 'Tab': return false;
      case 'Enter':
      case 'p': if (s.phase === 'buy_shares' && k === 'Enter') return false; this.place(); return true;
      case ' ': if (this.session.busy) this.skip(); else if (s.phase === 'place_tile' && this.sel) this.place(); return true;
      case 'd': this.discard(); return true;
      case 'b': this.trade(); return true;
      case 'e': this.endTurn(); return true;
      case 'i': this.toggleHand(); return true;
      case 'n': warRoom(this.session, 'holdings'); return true;
      case 's': warRoom(this.session, 'graph'); return true;
      case 'w': warRoom(this.session, 'all'); return true;
      case 'c': companyInfo(s); return true;
      default:
        if (/^[0-9]$/.test(k)) {
          const slot = (Number(k) + 9) % 10;
          const t = hand.find((x, i) => (x.slot ?? i) === slot);
          if (t) this.pick(t);
          return true;
        }
        return false;
    }
  }

  /* ---------- effects ---------- */

  private findCell(s: GameState, id: CompanyId): TileCoord | null {
    for (let row = 0; row < s.board.length; row++) {
      const col = s.board[row]!.findIndex((c) => c.type === 'company' && c.companyId === id);
      if (col >= 0) return { row, col };
    }
    return null;
  }
  private floatPrice(s: GameState, id: CompanyId, d: number): void {
    const at = this.findCell(s, id);
    if (!at) return;
    const r = this.board.cellRect(at);
    const el = h('div', { class: `float ${d < 0 ? 'down' : ''}`, style: `left:${r.x + r.w / 2}px;top:${r.y}px;--c:${livery(id).dark}` }, `${d > 0 ? '▲ +' : '▼ '}${money(d)}`);
    this.fx.append(el);
    setTimeout(() => el.remove(), 1700);
  }
  private banner(big: string, small: string, id: CompanyId | null, seat?: number, mini = false): void {
    this.fx.querySelectorAll('.banner').forEach((b) => b.remove());
    const l = id ? livery(id) : null;
    const el = h('div', { class: `banner ${mini ? 'mini' : ''}`, style: `--c:${l?.main ?? (seat !== undefined ? seatColor(seat) : '#7a2415')};--ink:${l?.ink ?? '#fff8e6'}` }, id ? emblem(id) : seat !== undefined ? hat(seat) : null, h('div', null, h('strong', null, big), h('span', null, small)));
    const r = this.field.getBoundingClientRect();
    el.style.left = `${r.x + r.width / 2}px`;
    el.style.top = `${r.y + r.height * (mini ? 0.1 : 0.24)}px`;
    this.fx.append(el);
    setTimeout(() => el.remove(), 1650);
  }

  /* ---------- rendering ---------- */

  render(): void {
    if (this.session.closed) return;
    this.board.show(this.s);
    this.renderPanels(this.s);
    this.showSelection();
  }

  private renderPanels(s: GameState): void {
    const focus = (document.activeElement as HTMLElement | null)?.id;
    this.renderTop(s);
    this.renderLeft(s);
    this.renderRight(s);
    this.renderTray();
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    this.countUp();
  }

  private renderTop(s: GameState): void {
    const p = decider(s);
    const seat = seatOf(s, p.id);
    const phase = s.phase === 'buy_shares' ? 1 : 0;
    const mine = !p.isAi;
    const last = !this.session.busy && mine && (emptyHanded(s) || (s.phase === 'buy_shares' && !activeCompanies(s).length));
    const steps = ['Place a chit', 'Trade shares', 'End turn'];
    const now = last ? 2 : phase;
    this.top.replaceChildren(
      button(glyphIcon('menu'), () => this.hooks.menu(), { cls: 'iconbtn', title: 'Menu (Esc)', id: 'b-menu' }),
      h('div', { class: 'turnplate', style: `--c:${seatColor(seat)}` }, hat(seat), h('div', null, h('strong', null, mine ? (this.session.humans > 1 ? `${p.name}’s turn` : 'Your turn') : `${p.name}’s turn`), h('small', null, `Round ${this.session.round} · ${num(s.tilePool.length)} chits left to draw`))),
      h('ol', { class: `steps ${mine ? '' : 'off'}` }, steps.map((t, i) => h('li', { class: i < now ? 'done' : i === now ? 'now' : '', 'aria-current': i === now ? 'step' : undefined }, h('i', null, i < now ? '✓' : i + 1), t))),
      h('div', { class: 'top-r' },
        h('span', { class: 'lbl' }, 'Rivals’ pace'),
        segmented<Speed>('Pace of computer turns', [
          { v: 'slow', label: 'Slow', title: 'Computer turns are shown slowly' },
          { v: 'normal', label: 'Normal' },
          { v: 'fast', label: 'Fast' },
          { v: 'instant', label: 'Instant', title: 'Computer turns happen at once; read the log' },
        ], settings.speed, (v) => setSetting('speed', v)),
        button(glyphIcon('chart'), () => warRoom(this.session, 'all'), { cls: 'iconbtn', title: 'War room: all statistics (W)', id: 'b-war' }),
        button(glyphIcon(settings.muted ? 'mute' : 'sound'), () => { sfx.toggleMute(); sfx.ambience(true); this.renderTop(this.s); }, { cls: 'iconbtn', title: settings.muted ? 'Sound on (M)' : 'Mute (M)', id: 'b-mute' }),
        button(glyphIcon('help'), () => this.hooks.help(), { cls: 'iconbtn', title: 'Rules and help (H)', id: 'b-help' }),
      ),
    );
  }

  private renderLeft(s: GameState): void {
    const best = Math.max(1, ...s.players.map((p) => worth(s, p)));
    const now = decider(s).id;
    const cards = s.players.map((p, i) => {
      const w = worth(s, p);
      const rank = rankOf(s, p.id);
      return h('li', { class: `baron ${p.id === now ? 'now' : ''}`, style: `--c:${seatColor(i)}` },
        h('div', { class: 'face' }, hat(i), h('div', { class: `rank r${rank}`, title: `Rank ${rank} by total worth` }, rank)),
        h('div', { class: 'baron-m' },
          h('div', { class: 'baron-n' }, h('b', null, p.name), h('small', null, p.isAi ? (p.aiDifficulty === 'dumb' ? 'dumb' : 'smart') : this.session.humans > 1 ? 'human' : 'you')),
          h('div', { class: 'bar' }, h('i', { style: `width:${(100 * w) / best}%` })),
          h('div', { class: 'baron-w' }, h('span', null, 'Cash ', h('b', { data: { n: String(p.cash), k: `cash-${p.id}` } }, money(p.cash))), h('span', { title: 'Cash plus the value of all shares' }, 'Worth ', h('b', { data: { n: String(w), k: `worth-${p.id}` } }, money(w))))));
    });
    const l = this.session.busy ? null : this.lessonNow();
    const t = this.tutorial ? (l ?? null) : null;
    this.left.replaceChildren(
      h('section', { class: `paper barons ${s.players.length > 4 ? 'many' : ''}` }, h('h3', null, 'Barons'), h('ol', null, cards)),
      t
        ? h('section', { class: 'paper lesson', 'aria-live': 'polite' },
            h('div', { class: 'lesson-h' }, h('span', null, `Lesson ${t.step} of ${LESSONS}`), button('Skip lessons', () => this.endTutorial(), { small: true })),
            h('h3', null, t.title), h('p', null, t.text))
        : this.logPanel(s),
    );
    const log = this.left.querySelector('.log ul');
    if (log) log.scrollTop = log.scrollHeight;
  }

  private logPanel(s: GameState): HTMLElement {
    const rows: HTMLElement[] = [];
    let round = -1;
    for (const e of this.session.log.slice(-60)) {
      if (e.round !== round) rows.push(h('li', { class: 'round' }, `Round ${(round = e.round)}`));
      rows.push(this.logLine(s, e));
    }
    return h('section', { class: 'paper log' }, h('h3', null, 'Field log'), h('ul', { tabindex: '0', 'aria-label': 'Field log' }, rows.length ? rows : h('li', { class: 'empty' }, 'Every move is written down here.')));
  }
  private logLine(s: GameState, e: LogEntry): HTMLElement {
    const seat = e.playerId ? seatOf(s, e.playerId) : -1;
    return h('li', { class: `k-${e.kind}` }, seat >= 0 ? hat(seat) : emblem(e.companies[0] ?? ''), h('span', null, seat >= 0 && h('b', null, `${s.players[seat]!.name} `), seat >= 0 ? speak(s.players[seat]!.name, e.text) : e.text, !e.text.endsWith('.') && '.'));
  }

  private renderRight(s: GameState): void {
    const viewer = this.session.humans === 1 ? s.players.find((p) => !p.isAi)! : s.players.find((p) => p.id === this.viewer) ?? this.me;
    const can = this.myTurn && s.phase === 'buy_shares';
    const spots = mergerSpots(s);
    const l = this.session.busy ? null : this.lessonNow();
    const rows = defs(s).map((d) => {
      const c = s.companies[d.id]!;
      const own = viewer.shares[d.id] ?? 0;
      if (!c.isActive)
        return h('li', { class: 'co idle' }, emblem(d.id, '', d.letter),
          h('div', { class: 'co-m' }, h('b', null, d.name), h('small', null, `Not founded · starts at ${rate(priceAt(s, d.id, 2))}`, own > 0 && h('em', null, ` · you hold ${num(own)}`))));
      const top = shareholders(s, d.id);
      const near = new Set(spots.filter((m) => m.companies.includes(d.id)).flatMap((m) => m.companies.filter((x) => x !== d.id)));
      const tie = top.length > 1 && top[0]!.shares[d.id] === top[1]!.shares[d.id];
      return h('li', { class: `co ${can ? 'can' : ''} ${l?.focus === 'market' && l.company === d.id ? 'glow' : ''}`, style: `--c:${livery(d.id).main};--d:${livery(d.id).dark}` },
        h('button', { type: 'button', class: 'co-b', id: `co-${d.id}`, title: can ? `Buy or sell ${d.name}` : `${d.name}: details`, onclick: () => (can ? this.trade(d.id) : companyInfo(this.s, d.id)) },
          emblem(d.id, '', d.letter),
          h('div', { class: 'co-m' },
            h('b', null, d.name),
            h('small', null, `${c.size} wells · pays ${rate(dividend(s, d.id))}`, near.size > 0 && h('span', { class: 'near', title: `One chit away from merging with ${joinNames([...near].map((x) => companyName(s, x)))}` }, kindIcon('merge'), [...near].slice(0, 2).map((x) => emblem(x)))),
            h('div', { class: 'own' },
              top.length ? top.slice(0, 2).map((p, i) => h('span', { class: i === 0 || tie ? 'lead' : '', title: `${p.name}: ${num(p.shares[d.id]!)} shares${i === 0 ? (tie ? ', tied for the lead' : ', largest owner') : ''}` }, playerHat(s, p), short(p.shares[d.id]!))) : h('span', { class: 'none' }, 'no owners'),
              h('span', { class: 'left-n' }, c.availableShares >= 100_000 ? '' : c.availableShares > 0 ? `${short(c.availableShares)} ${c.availableShares < 1000 ? 'for sale' : 'free'}` : 'sold out'))),
          h('div', { class: 'co-p' }, h('strong', { data: { n: String(price(s, d.id)), k: `p-${d.id}` } }, rate(price(s, d.id))), h('small', { class: own ? 'mine' : '' }, own ? `you: ${short(own)}` : 'you: 0'))));
    });
    this.right.replaceChildren(
      h('div', { class: 'mk-h' }, h('h3', null, 'Share market'), can && !activeCompanies(s).length ? h('span', null, 'No companies yet') : can ? button('Sell all', () => this.sellAll(), { small: true, id: 'b-sellall', disabled: !activeCompanies(s).some((d) => (viewer.shares[d.id] ?? 0) > 0), title: 'Sell every share you own' }) : h('span', null, 'Opens after your chit')),
      h('ul', null, rows),
    );
    this.right.classList.toggle('active', can);
  }

  private renderTray(): void {
    const s = this.s;
    const owner = this.handOwner;
    const placing = this.myTurn && s.phase === 'place_tile';
    const l = this.session.busy ? null : this.lessonNow();
    const show = owner && !this.hidden;
    const marks: HandMark[] = [];
    const hand = owner?.hand ?? this.me.hand;
    // Every chit keeps its place in the rack; a used one leaves a gap until the owner's next turn.
    const rack = Array.from({ length: Math.max(s.config.handSize, hand.length) }, (_, i) => hand.find((t, k) => (t.slot ?? k) === i) ?? null);
    const chits = rack.map((t, i) => {
      if (!t) return h('div', { class: 'chit gone', title: s.tilePool.length ? 'A new chit comes at the start of the next turn' : 'All chits have been drawn' });
      if (!show) return h('div', { class: 'chit back' });
      const kind = this.kindOf(t);
      if (kind && !t.isBlank) marks.push({ at: t, kind });
      const on = this.sel && sameTile(this.sel.tile, t);
      const glow = l?.chit && sameTile(l.chit, t);
      const el = h('button', {
        type: 'button', id: `chit-${i}`, class: `chit ${kind ?? 'wait'} ${on ? 'on' : ''} ${glow ? 'glow' : ''}`, 'aria-pressed': String(Boolean(on)),
        title: kind ? KIND_WORD[kind] : 'Chits are placed at the start of your turn',
        onclick: (e: MouseEvent) => { if (e.detail < 2) this.pick(t); },
        ondblclick: () => { this.pick(t); this.place(); },
        onpointerenter: () => { this.hoverChit = t; this.showSelection(); },
        onpointerleave: () => { this.hoverChit = null; this.showSelection(); },
        onpointerdown: (e: PointerEvent) => placing && this.drag(e, t),
      }, h('b', null, t.isBlank ? 'Blank' : formatCoord(t)), kind ? h('span', null, kindIcon(kind), h('small', null, t.isBlank ? 'Anywhere' : KIND_WORD[kind])) : h('span', null, h('small', null, t.isBlank ? 'Anywhere' : 'Next turn')));
      return el;
    });
    const n = chits.length;
    this.tray.replaceChildren(
      h('section', { class: `hand ${n > 7 ? 'two' : ''}` },
        h('div', { class: 'tray-h' }, h('h3', null, owner && this.session.humans === 1 ? 'Your chits' : `${(owner ?? this.me).name}’s chits`), show !== null && button([glyphIcon('eye'), this.hidden ? 'Show' : 'Hide'], () => this.toggleHand(), { small: true, key: 'I', id: 'b-hide' })),
        h('div', { class: 'chits' }, chits)),
      h('section', { class: 'paper forecast', 'aria-live': 'polite' }, this.forecast()),
      h('section', { class: 'acts' }, this.actions(l)),
    );
    this.board.setMarks(marks);
  }

  private actions(l: Lesson | null): HTMLElement[] {
    const s = this.s;
    if (!this.myTurn) return [button([glyphIcon('skip'), 'Skip ahead'], () => this.skip(), { key: 'Space', id: 'b-skip', disabled: this.rushing || !this.session.busy })];
    if (s.phase === 'buy_shares')
      return [
        button('Buy or sell shares', () => this.trade(l?.company), { key: 'B', primary: l?.focus === 'market' && !this.boughtNow(), disabled: !activeCompanies(s).length, id: 'b-trade2', cls: l?.focus === 'market' && !this.boughtNow() ? 'glow' : '' }),
        button('End turn', () => this.endTurn(), { key: 'E', primary: !(l?.focus === 'market' && !this.boughtNow()), id: 'b-end', cls: l?.focus === 'end' || (l?.focus === 'market' && this.boughtNow()) ? 'glow' : '' }),
      ];
    if (emptyHanded(s)) return [button('End turn', () => this.endTurn(), { key: 'E', primary: true, id: 'b-end' })];
    const t = this.sel?.tile;
    const p = t && this.sel?.at ? this.previewOf(t, this.sel.at) : null;
    const right = t && l?.chit && sameTile(t, l.chit);
    return [
      button('Drill here', () => this.place(), { key: 'Enter', primary: true, disabled: !p || p.kind === 'blocked', id: 'b-place', cls: right ? 'glow' : '' }),
      button('Discard chit', () => this.discard(), { key: 'D', disabled: !t || Boolean(l?.chit), primary: p?.kind === 'blocked', title: 'Give this chit away instead of placing one. Its square stays empty for good.', id: 'b-discard' }),
    ];
  }

  /** The middle of the tray: what is happening, or what the chosen chit would do. */
  private forecast(): HTMLElement[] {
    const s = this.s;
    if (this.saying && !this.myTurn) {
      const { who, text, companies } = this.saying;
      return [h('div', { class: 'say' }, playerHat(s, who, 'big'), h('p', null, h('b', null, who.name), ` ${speak(who.name, text)}`), companies.length > 0 && h('span', { class: 'say-e' }, companies.map((c) => emblem(c))))];
    }
    if (!this.myTurn) return [h('div', { class: 'say' }, playerHat(s, decider(s), 'big'), h('p', null, h('b', null, decider(s).name), ' is on the move.'))];
    if (s.phase === 'buy_shares') {
      const on = activeCompanies(s);
      if (!on.length) return this.tell('No shares to trade yet', 'Two neighbouring wells make a company. Until then, just end your turn.');
      if (this.me.cash < Math.min(...on.map((d) => price(s, d.id)))) return this.tell('Out of cash', 'You can sell shares to raise money, or end your turn.');
      return this.tell('The share market is open', settings.hints ? this.tradeHint() : 'Buy or sell shares, then end your turn.');
    }
    if (s.phase !== 'place_tile') return this.tell('A decision is needed', 'Make your choice in the window above.');
    const t = this.sel;
    if (!t) {
      if (this.hidden) return this.tell('Your chits are hidden', 'Press I or the Show button to look at them.');
      const l = this.lessonNow();
      if (l?.chit) return this.tell('Pick the glowing chit', `Click ${formatCoord(l.chit)} below, or its paper tag on the map.`);
      if (emptyHanded(s)) return this.tell('You have no chits', 'Nothing to place this turn. End your turn; you draw again if chits are left.');
      const kinds = this.me.hand.map((x) => this.kindOf(x));
      if (kinds.every((k) => k === 'blocked')) return this.tell('All your chits are dark', `Each would found a new company, but all ${defs(s).length} are on the field. Pick the one you need least and discard it. The others may work again later.`);
      const best = kinds.includes('merge') ? 'One of your chits can force a merger.' : kinds.includes('found') ? 'One of your chits can found a company, which earns free shares.' : kinds.includes('grow') ? 'One of your chits can make a company grow.' : '';
      return this.tell('Pick a chit', `Each chit fits one square, marked with a paper tag on the map. ${settings.hints ? best : ''}`);
    }
    if (!t.at) return this.tell('Blank chit', 'A blank may go on any free square. Click a square or move with the arrow keys. You may also discard it.');
    return this.explain(this.previewOf(t.tile, t.at));
  }
  private tell(title: string, text: string): HTMLElement[] {
    return [h('div', { class: 'tell' }, h('h3', null, title), h('p', null, text))];
  }
  private tradeHint(): string {
    const s = this.s;
    const me = this.me;
    const spot = mergerSpots(s)[0];
    if (spot) return `${joinNames(spot.companies.map((i) => companyName(s, i)))} are one chit from merging. ${takeover(s, spot.companies)}`;
    const lost = activeCompanies(s).find((d) => {
      const top = shareholders(s, d.id);
      return top[0] && top[0].id !== me.id && (me.shares[d.id] ?? 0) > 0;
    });
    if (lost) return `${shareholders(s, lost.id)[0]!.name} owns more of ${lost.name} than you. The largest owner earns the most in a takeover.`;
    return 'Buy into companies that will grow, or into cheap ones that will be taken over.';
  }

  private explain(p: MovePreview): HTMLElement[] {
    const s = this.s;
    const at = formatCoord(p.at);
    const head = (t: string): HTMLElement => h('h3', null, kindIcon(p.kind), t);
    const body: (HTMLElement | string)[] = [];
    if (p.kind === 'blocked') return [h('div', { class: 'tell bad' }, head(`${at} is blocked`), h('p', null, p.reason!))];
    if (p.kind === 'lone') return [h('div', { class: 'tell' }, head(`Lone well at ${at}`), h('p', null, 'No neighbours, so nothing else happens yet. A well next to it can found a company later.'))];
    if (p.kind === 'found') {
      body.push(h('p', null, `You found a new company with ${p.sizeAfter} wells, choose its name, and receive `, h('b', null, `${num(p.founderShares!)} free shares`), '.'), h('div', { class: 'choices' }, p.foundable!.map((i) => emblem(i))));
      return [h('div', { class: 'tell' }, head(`Found a company at ${at}`), ...body)];
    }
    if (p.kind === 'grow') {
      const n = this.me.shares[p.company!] ?? 0;
      return [h('div', { class: 'tell' }, head(`${companyName(s, p.company!)} grows`),
        h('div', { class: 'fc-row' }, emblem(p.company!), h('span', null, h('small', null, 'Wells'), h('b', null, `${p.sizeBefore} → ${p.sizeAfter}`)), h('span', null, h('small', null, 'Share price'), h('b', null, p.priceBefore === p.priceAfter ? `${rate(p.priceBefore!)} (no change)` : `${rate(p.priceBefore!)} → ${rate(p.priceAfter!)}`)), h('span', null, h('small', null, n ? `Your ${num(n)} shares` : 'You own none'), h('b', { class: p.gain ? 'good' : '' }, p.gain ? `+${money(p.gain)}` : '$0'))))];
    }
    const nm = (i: CompanyId): string => companyName(s, i);
    const bon = (p.losses ?? []).flatMap((m) => m.bonuses.map((b) => ({ ...b, defunct: m.defunct })));
    return [h('div', { class: 'tell' }, head(`${nm(p.survivor!)} takes over ${joinNames((p.losses ?? []).map((m) => nm(m.defunct)))}`),
      h('div', { class: 'fc-row' }, emblem(p.survivor!), h('span', null, h('small', null, 'Wells'), h('b', null, `${p.sizeBefore} → ${p.sizeAfter}`)), h('span', null, h('small', null, 'Share price'), h('b', null, `${rate(p.priceBefore!)} → ${rate(p.priceAfter!)}`)),
            h('span', { class: 'wide' }, h('small', null, 'Bonuses'), h('div', { class: 'bon' }, bon.length ? bon.slice(0, 4).map((b) => h('span', { title: `${s.players[seatOf(s, b.playerId)]!.name}, from ${nm(b.defunct)}` }, hat(seatOf(s, b.playerId)), h('b', null, money(b.amount)))) : 'none, nobody owns shares'))))];
  }

  /** Numbers roll to their new value and say by how much they changed. */
  private countUp(): void {
    for (const el of this.el.querySelectorAll<HTMLElement>('[data-n]')) {
      const k = el.dataset.k!;
      const to = Number(el.dataset.n);
      const from = this.shown.get(k);
      this.shown.set(k, to);
      if (from === undefined || Math.abs(from - to) < 0.005) continue;
      el.classList.add(to > from ? 'up' : 'dn');
      if (settings.motion !== 'full' || this.pace() === 0) continue;
      if (k.startsWith('cash')) {
        const tag = h('i', { class: `delta ${to > from ? 'up' : 'dn'}` }, `${to > from ? '+' : ''}${money(to - from)}`);
        const r = el.getBoundingClientRect();
        tag.style.left = `${r.right}px`;
        tag.style.top = `${r.top}px`;
        this.fx.append(tag);
        setTimeout(() => tag.remove(), 1500);
      }
      const t0 = performance.now();
      const frame = (t: number): void => {
        if (!el.isConnected) return;
        const q = Math.min(1, (t - t0) / 480);
        el.textContent = (k.startsWith('p-') ? rate : money)(q < 1 ? Math.round(from + (to - from) * (1 - (1 - q) ** 3)) : to);
        if (q < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
  }

  /* ---------- dragging a chit onto the field ---------- */

  private drag(e: PointerEvent, t: TileCoord): void {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let ghost: HTMLElement | null = null;
    const move = (m: PointerEvent): void => {
      if (!ghost) {
        if (Math.hypot(m.clientX - x0, m.clientY - y0) < 8) return;
        this.pick(t);
        ghost = h('div', { class: 'chit ghost' }, h('b', null, t.isBlank ? 'Blank' : formatCoord(t)));
        document.body.append(ghost);
      }
      ghost.style.left = `${m.clientX}px`;
      ghost.style.top = `${m.clientY}px`;
      const at = this.board.cellFromClient(m.clientX, m.clientY);
      if (t.isBlank && at && this.sel && (this.sel.at?.row !== at.row || this.sel.at?.col !== at.col)) {
        this.sel = { tile: t, at };
        this.showSelection();
      }
    };
    const up = (m: PointerEvent): void => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      if (!ghost) return;
      ghost.remove();
      const at = this.board.cellFromClient(m.clientX, m.clientY);
      if (!at) return;
      if (t.isBlank) this.place(t, at);
      else if (at.row === t.row && at.col === t.col) this.place(t, t);
      else {
        sfx.refuse();
        toast(`${formatCoord(t)} belongs on its own square. Look for the bright frame on the map.`, 'warn');
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }
}

export { def };
