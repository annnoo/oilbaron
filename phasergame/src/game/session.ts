import {
  activeCompanies,
  activePlayer,
  apply,
  companyName,
  computerDisposal,
  decider,
  def,
  formatCoord,
  joinNames,
  money,
  num,
  planComputerTurn,
  price,
  rate,
  withChitNotes,
  worth,
  type CompanyId,
  type GameAction,
  type GameState,
  type MergerReport,
  type PlayerState,
  type TileCoord,
} from './rules';

export type LogKind = 'place' | 'found' | 'grow' | 'merge' | 'bonus' | 'trade' | 'dividend' | 'discard' | 'info';
export interface LogEntry {
  round: number;
  playerId: string | null;
  kind: LogKind;
  text: string;
  companies: CompanyId[];
}

/** One engine action together with everything that visibly changed because of it. */
export interface Step {
  prev: GameState;
  next: GameState;
  action: GameAction | null;
  actor: PlayerState;
  placed: TileCoord | null;
  discarded: TileCoord | null;
  founded: CompanyId | null;
  founderShares: number;
  prices: { company: CompanyId; from: number; to: number }[];
  mergers: MergerReport[];
  /** Paid to the player whose turn begins with this step. */
  dividend: { playerId: string; amount: number } | null;
  entries: LogEntry[];
}

const plural = (n: number, w: string): string => `${num(n)} ${w}${n === 1 ? '' : 's'}`;

/** Log sentences are written in the third person; a player called "You" is addressed directly. */
export function speak(name: string, text: string): string {
  if (name.toLowerCase() !== 'you') return text;
  return text.replace(/\b(drill|build|start|force|found|receive|collect|sell|trade|keep|buy|discard|earn|choose)s\b/g, '$1').replace('is choosing', 'are choosing');
}

export function describeStep(prev: GameState, action: GameAction | null, next: GameState, round: number): Step {
  const actor = decider(prev);
  const entries: LogEntry[] = [];
  const say = (kind: LogKind, text: string, companies: CompanyId[] = [], playerId: string | null = actor.id): void => {
    entries.push({ round, playerId, kind, text, companies });
  };
  const nm = (id: CompanyId): string => companyName(next, id);
  // One line per trade, however many companies a computer player deals in.
  const deal = (verb: string, orders: { companyId: CompanyId; count: number }[]): void => {
    const real = orders.filter((o) => o.count > 0);
    if (real.length === 1) say('trade', `${verb} ${plural(real[0]!.count, 'share')} of ${nm(real[0]!.companyId)}`, [real[0]!.companyId]);
    else if (real.length) say('trade', `${verb} ${joinNames(real.map((o) => `${num(o.count)} ${def(next, o.companyId).shortName ?? nm(o.companyId)}`))}`, real.map((o) => o.companyId));
  };

  const prices = prev.config.companies
    .filter((d) => prev.companies[d.id]?.isActive && next.companies[d.id]?.isActive)
    .map((d) => ({ company: d.id, from: price(prev, d.id), to: price(next, d.id) }))
    .filter((p) => p.from !== p.to);

  let placed: TileCoord | null = null;
  let discarded: TileCoord | null = null;
  let founded: CompanyId | null = null;
  let founderShares = 0;
  let dividend: Step['dividend'] = null;

  if (action?.type === 'PLACE_TILE') placed = action.coord;
  if (action?.type === 'PLACE_BLANK_TILE') placed = action.targetCoord;

  // The engine lists the mergers of a turn; the new ones belong to this step.
  const mergers = action?.type === 'END_TURN' ? [] : (next.mergerReports ?? []).slice(prev.mergerReports?.length ?? 0);

  if (placed) {
    const at = formatCoord(placed);
    if (next.phase === 'choose_founding_company') say('place', `builds at ${at} and starts a new company`);
    else if (mergers.length) say('merge', `builds at ${at} and forces a merger`);
    else {
      const grown = prices[0] ?? null;
      const cell = next.board[placed.row]?.[placed.col];
      if (cell?.type === 'company') {
        const extra = grown ? `, shares rise to ${rate(grown.to)}` : '';
        say('grow', `builds at ${at}: ${nm(cell.companyId)} grows to ${next.companies[cell.companyId]!.size} wells${extra}`, [cell.companyId]);
      } else say('place', `drills a lone well at ${at}`);
    }
  }
  if (action?.type === 'CHOOSE_FOUNDED_COMPANY') {
    founded = action.companyId;
    const i = next.players.findIndex((p) => p.id === actor.id);
    founderShares = (next.players[i]!.shares[founded] ?? 0) - (prev.players[i]!.shares[founded] ?? 0);
    say('found', `founds ${nm(founded)} and receives ${plural(founderShares, 'free share')}`, [founded]);
  }
  for (const m of mergers) {
    say('merge', `${nm(m.survivingCompanyId)} takes over ${nm(m.defunctCompanyId)}`, [m.survivingCompanyId, m.defunctCompanyId], null);
    for (const r of m.players) if (r.bonus > 0) say('bonus', `collects a ${money(r.bonus)} bonus from ${nm(m.defunctCompanyId)}`, [m.defunctCompanyId], r.playerId);
  }
  if (action?.type === 'DISPOSE_MERGER_SHARES') {
    const id = prev.pendingMerger!.currentDefunctCompanyId!;
    const sv = prev.pendingMerger!.survivingCompanyId!;
    const { sell, trade, hold } = action.choices;
    const bits: string[] = [];
    const i = next.players.findIndex((p) => p.id === actor.id);
    const got = (next.players[i]!.shares[sv] ?? 0) - (prev.players[i]!.shares[sv] ?? 0);
    // With hard share limits the part of a trade that does not fit is sold.
    const room = prev.config.hardShareLimits ? prev.companies[sv]!.availableShares : Infinity;
    const surplus = Math.floor(trade / 2) > room ? trade - 2 * got : 0;
    if (sell + surplus) bits.push(`sells ${num(sell + surplus)}${surplus ? ` (${num(surplus)} could not be traded)` : ''}`);
    if (trade - surplus) bits.push(`trades ${num(trade - surplus)} for ${num(got)} ${nm(sv)}`);
    if (hold) bits.push(`keeps ${num(hold)}`);
    if (bits.length) say('trade', `${bits.join(', ')} (old ${nm(id)} shares)`, [id]);
  }
  if (action?.type === 'BUY_SHARES')
    deal('buys', action.purchases);
  if (action?.type === 'SELL_SHARES')
    deal('sells', action.sales);
  if (action?.type === 'SELL_ALL_SHARES') say('trade', 'sells every share');
  if (action?.type === 'DISCARD_DEAD_TILE') {
    discarded = action.coord;
    say('discard', action.coord.isBlank ? 'discards a blank' : `discards ${formatCoord(action.coord)}`);
  }
  const pay = action?.type === 'END_TURN' ? next.lastDividendPayout : null;
  if (pay && pay.totalDividend >= 0.005) {
    dividend = { playerId: pay.playerId, amount: pay.totalDividend };
    say('dividend', `collects ${money(pay.totalDividend)} in dividends`, [], pay.playerId);
    if (next.activePlayerIndex <= prev.activePlayerIndex) entries[entries.length - 1]!.round = round + 1;
  }
  return { prev, next, action, actor, placed, discarded, founded, founderShares, prices, mergers, dividend, entries };
}

export interface SessionExtras {
  log: LogEntry[];
  worths: number[][];
  round: number;
}

export interface SessionHooks {
  /** Show the step; the next one starts when the promise resolves. */
  present(step: Step): Promise<void>;
  /** Called before a computer player acts. */
  thinking(player: PlayerState, action: GameAction | null): Promise<void>;
  /** A person has to decide something now. */
  prompt(): void;
  over(): void;
}

/** Runs one game: applies actions, plays computer turns step by step, keeps the log. */
export class Session {
  log: LogEntry[] = [];
  worths: number[][] = [];
  round = 1;
  busy = false;
  closed = false;
  /** Tutorial script for the rival's first moves. */
  script: ((s: GameState) => GameAction | null) | null = null;
  private queue: GameAction[] = [];
  private planFinal: GameState | null = null;
  private pending: { index: number; toHuman: boolean }[] = [];

  constructor(
    public state: GameState,
    private hooks: SessionHooks,
    extras?: SessionExtras | null,
  ) {
    if (extras) {
      this.log = extras.log;
      this.worths = extras.worths;
      this.round = extras.round;
    } else this.record();
  }

  extras(): SessionExtras {
    return { log: this.log.slice(-400), worths: this.worths, round: this.round };
  }
  private record(): void {
    this.worths.push(this.state.players.map((p) => worth(this.state, p)));
  }
  get humans(): number {
    return this.state.players.filter((p) => !p.isAi).length;
  }

  /** Swap a seat between person and computer. During a computer's turn it waits for the end of that turn. */
  setSeat(index: number, computer: boolean): void {
    if (this.busy) {
      this.pending.push({ index, toHuman: !computer });
      return;
    }
    this.applySeat(index, computer);
  }
  private applySeat(index: number, computer: boolean): void {
    const p = this.state.players[index]!;
    if (p.isAi === computer || this.state.phase === 'game_over') return;
    this.state = apply(this.state, { type: 'SET_PLAYER_CONTROL', playerId: p.id, control: computer ? 'computer' : 'human' });
  }
  isSwitching(index: number): boolean {
    return this.pending.some((p) => p.index === index);
  }

  async act(action: GameAction): Promise<void> {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      await this.step(action, apply(this.state, action));
      await this.loop();
    } finally {
      this.busy = false;
    }
    this.settle();
  }

  async run(): Promise<void> {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      await this.loop();
    } finally {
      this.busy = false;
    }
    this.settle();
  }

  private settle(): void {
    if (this.closed) return;
    if (this.state.phase === 'game_over') this.hooks.over();
    else this.hooks.prompt();
  }

  private async step(action: GameAction | null, next: GameState): Promise<void> {
    const prev = this.state;
    const s = describeStep(prev, action, next, this.round);
    this.state = next;
    this.log.push(...s.entries);
    if (action?.type === 'END_TURN' || next.phase === 'game_over') {
      this.record();
      if (next.activePlayerIndex <= prev.activePlayerIndex) this.round++;
      for (const p of this.pending) this.applySeat(p.index, !p.toHuman);
      this.pending = [];
    }
    await this.hooks.present(s);
  }

  private async loop(): Promise<void> {
    while (!this.closed && this.state.phase !== 'game_over') {
      const s = this.state;
      const onTurn = activePlayer(s);
      const who = decider(s);
      if (!who.isAi) {
        this.queue = [];
        this.planFinal = null;
        return;
      }
      let action: GameAction | null = null;
      if (s.phase === 'dispose_merger_shares') action = computerDisposal(s);
      else if (onTurn.isAi) action = this.script?.(s) ?? this.nextPlanned(s);
      if (action?.type === 'DISPOSE_MERGER_SHARES') this.queue = this.queue.filter((q, i) => i > 0 || q.type !== 'DISPOSE_MERGER_SHARES');
      await this.hooks.thinking(who, action);
      if (this.closed) return;
      if (!action) throw new Error('The computer player found no move');
      let next = apply(this.state, action);
      if (this.planFinal && (action.type === 'PLACE_TILE' || action.type === 'DISCARD_DEAD_TILE')) next = withChitNotes(next, this.planFinal, onTurn.id);
      if (action.type === 'END_TURN') this.planFinal = null;
      await this.step(action, next);
    }
  }

  private nextPlanned(s: GameState): GameAction | null {
    if (!this.queue.length) {
      const plan = planComputerTurn(s);
      this.queue = plan.actions;
      this.planFinal = plan.final;
    }
    return this.queue.shift() ?? null;
  }
}
