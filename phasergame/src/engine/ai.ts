import { createInitialGameState } from './config';
import { createRng } from './random';
import { calculateNetWorth, calculateSharePrice, countHeldShares, getPurchaseAllowance } from './market';
import { calculateMajorityBonus } from './merger';
import { gameReducer } from './reducer';
import type {
  CompanyId,
  GameConfig,
  GameState,
  HandTile,
  PlayerState,
  ShareDispositionChoices,
  SharePurchase,
  ShareSale,
  TileCoord,
} from './types';

/*
 * The computer players of the original, ported routine by routine. The addresses name the
 * routine in decompile/. Odd-looking details are the original's and are kept on purpose:
 * tests replay recorded games of the original and expect every decision to be the same.
 */

type Difficulty = 'dumb' | 'smart';

const EMPTY = 0;
const SINGLE = 9;

/** Neighbour offsets as [column, row] in the original's scan order: left, up, down, right. */
const NEIGHBOURS = [[-1, 0], [0, -1], [0, 1], [1, 0]] as const;

/** Working copy of the game as the original's routines see it. Companies are 1..8. */
interface View {
  state: GameState;
  me: number;
  /** grid[column][row]: 0 empty, 1..8 company, 9 single square */
  grid: number[][];
  ids: (CompanyId | null)[];
  price: number[];
  increment: number[];
  shares: number[][];
  held: number[];
  wealth: number[];
  activeCount: number;
  limit: number;
}

function createView(state: GameState, me: number): View {
  const { companies, boardRows, boardCols, totalSharesPerCompany } = state.config;
  const ids: (CompanyId | null)[] = [null, ...companies.map((def) => def.id)];
  const price = [0, ...companies.map((def) => calculateSharePrice(def, state.companies[def.id]?.size ?? 0))];
  const grid = Array.from({ length: boardCols }, (_, col) =>
    Array.from({ length: boardRows }, (_, row) => {
      const cell = state.board[row]![col]!;
      if (cell.type === 'company') return ids.indexOf(cell.companyId);
      return cell.type === 'unincorporated' ? SINGLE : EMPTY;
    })
  );
  return {
    state,
    me,
    grid,
    ids,
    price,
    increment: [0, ...companies.map((def) => def.priceDelta)],
    shares: state.players.map((p) => [0, ...companies.map((def) => p.shares[def.id] ?? 0)]),
    held: [0, ...companies.map((def) => countHeldShares(state.players, def.id))],
    wealth: state.players.map((p) => calculateNetWorth(p, state.companies, companies)),
    activeCount: price.filter((p) => p > 0).length,
    limit: totalSharesPerCompany,
  };
}

function companyNumbers(view: View): number[] {
  return view.ids.map((_, c) => c).slice(1);
}

/** 1008:80b8 */
function companySize(view: View, company: number): number {
  let size = 0;
  for (const column of view.grid) for (const value of column) if (value === company) size++;
  return size;
}

/** 1008:813e: open squares around a company, counted once per touching square. */
function openEdges(view: View, company: number): number {
  let edges = 0;
  view.grid.forEach((column, col) =>
    column.forEach((value, row) => {
      if (value !== company) return;
      for (const [dc, dr] of NEIGHBOURS) if (view.grid[col + dc]?.[row + dr] === EMPTY) edges++;
    })
  );
  return edges;
}

/** 1008:1abd: what a square becomes: the dearest neighbouring company, else a single. */
function joinedCompany(view: View, { col, row }: TileCoord): number {
  let joined = SINGLE;
  let best = 0;
  for (const [dc, dr] of NEIGHBOURS) {
    const value = view.grid[col + dc]?.[row + dr] ?? EMPTY;
    if (value !== EMPTY && value !== SINGLE && view.price[value]! > best) {
      joined = value;
      best = view.price[value]!;
    }
  }
  return joined;
}

/** The last other company around a square, or null. */
function otherNeighbour(view: View, { col, row }: TileCoord, own: number): number | null {
  let other: number | null = null;
  for (const [dc, dr] of NEIGHBOURS) {
    const value = view.grid[col + dc]?.[row + dr] ?? EMPTY;
    if (value !== EMPTY && value !== SINGLE && value !== own) other = value;
  }
  return other;
}

/** Runs `fn` with a square provisionally set to a value. */
function withCell<T>(view: View, { col, row }: TileCoord, value: number, fn: () => T): T {
  const column = view.grid[col]!;
  const before = column[row]!;
  column[row] = value;
  try {
    return fn();
  } finally {
    column[row] = before;
  }
}

/** 1008:8826: holds more shares of a company than every other player. */
function hasMajority(view: View, company: number, player: number): boolean {
  const own = view.shares[player]![company]!;
  return own > 0 && view.shares.every((s, i) => i === player || s[company]! < own);
}

/**
 * 1008:826e: the closest other company and its distance. Distances of 7 and more are not
 * seen, and the search ends early once something within 2 is found.
 */
function nearestCompany(view: View, own: number): { company: number; distance: number } {
  if (view.activeCount < 2) return { company: own, distance: 7 };
  const { grid } = view;
  let best = { company: 1, distance: 7 };
  for (let col = 0; col < grid.length; col++) {
    for (let row = 0; row < grid[col]!.length; row++) {
      if (grid[col]![row] !== own) continue;
      for (let c = 0; c < grid.length; c++) {
        for (let r = 0; r < grid[c]!.length; r++) {
          const value = grid[c]![r]!;
          if (value === EMPTY || value === SINGLE || value === own) continue;
          const distance = Math.sqrt((c - col) ** 2 + (r - row) ** 2);
          if (distance < best.distance) best = { company: value, distance };
          if (best.distance <= 2) return best;
        }
      }
    }
  }
  return best;
}

/**
 * 1008:88d9: what a merger of two companies is worth to a player. Counts the majority
 * bonus, the gain from trading shares and the growth of the survivor. Only the player who
 * gains most gets a positive answer; everybody else gets -5.
 */
function mergerValue(view: View, a: number, b: number, me: number): number {
  const { state, price, shares } = view;
  const [defunct, survivor] = price[b]! <= price[a]! ? [b, a] : [a, b];
  let growthSquares = companySize(view, defunct);
  const survivorSize = companySize(view, survivor);
  if (growthSquares + survivorSize > 45) growthSquares = 45 - survivorSize;
  const growth = Math.max(0, growthSquares) * view.increment[survivor]!;
  const tradeGain = (price[survivor]! + growth) / 2 - price[defunct]!;
  let tradeable = (view.limit - view.held[survivor]!) * 2;

  const values: number[] = [];
  for (let i = 0; i < shares.length; i++) {
    const player = (me + i) % shares.length;
    let value = 0;
    if (hasMajority(view, defunct, player)) {
      value = calculateMajorityBonus(state.config.companies[defunct - 1]!, price[defunct]!);
    }
    if (tradeGain > 0) {
      let traded = shares[player]![defunct]!;
      if (state.config.hardShareLimits) {
        traded = Math.min(traded, tradeable);
        tradeable -= traded;
      }
      value += traded * tradeGain;
    }
    values[player] = value + shares[player]![survivor]! * growth;
  }

  const best = values.reduce((max, value, i) => (value > values[max]! ? i : max), 0);
  return best === me ? values[me]! : -5;
}

// ---------------------------------------------------------------------------
// Founding
// ---------------------------------------------------------------------------

/** Prices the founding routine assumes, whatever the real ones are (1048:0923). */
const TIER_PRICE = { high: 40, mid: 20, low: 7.5, custom: 7.5 } as const;

/**
 * 1048:0988: the company a computer founds. Starts with the first inactive one; every later
 * one replaces it if the player still holds more than half of its shares or could afford a
 * large part of it.
 */
function companyToFound(view: View): number {
  const { state, me, price, shares, limit } = view;
  const { cash } = state.players[me]!;
  let choice = 0;
  for (const c of companyNumbers(view)) {
    if (price[c] !== 0) continue;
    if (choice === 0) choice = c;
    const tierPrice = TIER_PRICE[state.config.companies[c - 1]!.tier];
    if (
      shares[me]![c]! > Math.floor(limit / 2) ||
      cash / tierPrice > (limit * 3) / 5 ||
      view.wealth[me]! / tierPrice > (limit * 2) / 3
    ) {
      choice = c;
    }
  }
  return choice;
}

/** The company the active computer player founds. */
export function getBestFoundedCompany(
  state: GameState,
  availableCompanyIds: readonly CompanyId[]
): CompanyId {
  if (availableCompanyIds.length === 0) throw new Error('No available companies to found');
  const view = createView(state, state.activePlayerIndex);
  const choice = view.ids[companyToFound(view)];
  return choice && availableCompanyIds.includes(choice) ? choice : availableCompanyIds[0]!;
}

// ---------------------------------------------------------------------------
// Choosing a chit
// ---------------------------------------------------------------------------

/** 1008:91bd */
function foundingValue(view: View): number {
  const company = companyToFound(view);
  const base = company > 0 ? view.state.config.companies[company - 1]!.basePrice : 0;
  let value = base * 10 * 1.25;
  if (view.held[company]! < Math.floor((view.limit * 2) / 3)) value += view.wealth[view.me]! * 0.2;
  return value;
}

/** 1008:93e6. The square is already set to `own` in the grid. */
function expansionValue(view: View, tile: TileCoord, own: number): number {
  const { me, price, shares } = view;
  if (!hasMajority(view, own, me)) return -100;
  let value = shares[me]![own]! * view.increment[own]!;
  const after = nearestCompany(view, own);
  if (
    after.company !== own &&
    (price[own]! > price[after.company]! || hasMajority(view, after.company, me))
  ) {
    const before = withCell(view, tile, EMPTY, () => nearestCompany(view, own));
    if (after.distance < 4 && after.distance < before.distance) {
      value += mergerValue(view, before.company, own, me) * 1.2;
    }
  }
  return value;
}

function scoreTile(view: View, tile: TileCoord): { score: number; grows: boolean } {
  const joined = joinedCompany(view, tile);
  if (joined === SINGLE) {
    const founds = NEIGHBOURS.some(
      ([dc, dr]) => view.grid[tile.col + dc]?.[tile.row + dr] === SINGLE
    );
    return { score: founds ? foundingValue(view) : 1, grows: false };
  }
  return withCell(view, tile, joined, () => {
    const other = otherNeighbour(view, tile, joined);
    const score =
      other === null
        ? expansionValue(view, tile, joined)
        : mergerValue(view, other, joined, view.me);
    return { score, grows: true };
  });
}

export interface TileDecision {
  /** Chit to place, or null to discard instead. */
  place: HandTile | null;
  discard: HandTile | null;
  /** The hand with the ages the decision leaves behind. */
  hand: HandTile[];
}

/**
 * 1008:963a: picks the chit with the highest score above 0. A chit that would help to
 * extend or merge a company is passed over in every second turn it is held, because a
 * positive score resets the age of older chits and only aged ones are eligible. Dumb
 * players multiply each score by a random factor. Without a candidate the first chit of
 * the rack is discarded.
 */
export function decideTile(
  state: GameState,
  playerIndex: number,
  difficulty: Difficulty = state.players[playerIndex]?.aiDifficulty ?? 'smart',
  rng: () => number = Math.random
): TileDecision {
  const view = createView(state, playerIndex);
  const hand = state.players[playerIndex]!.hand.map((tile): HandTile => ({ ...tile }));
  let place: HandTile | null = null;
  let best = 0;

  for (const tile of hand) {
    if (tile.isBlank || tile.blocked) continue;
    const { score, grows } = scoreTile(view, tile);
    const age = tile.age ?? 1;
    if (grows && score > 0 && age > 1) tile.age = 0;
    const weighted =
      difficulty === 'dumb' ? (Math.floor(rng() * 100) * score) / 100 + 0.01 : score;
    if ((tile.age ?? 1) > 0 && weighted > best) {
      best = weighted;
      place = tile;
    }
  }
  return { place, discard: place ? null : (hand[0] ?? null), hand };
}

/** The chit a computer would place, or null if it would rather discard one. */
export function getBestTileMove(
  state: GameState,
  playerIndex: number,
  difficulty?: Difficulty,
  rng: () => number = Math.random
): TileCoord | null {
  return decideTile(state, playerIndex, difficulty, rng).place;
}

// ---------------------------------------------------------------------------
// Buying and selling
// ---------------------------------------------------------------------------

/** 1008:9c3e: for a chit that merges, the company whose shares are worth holding. */
function mergerTarget(view: View, tile: TileCoord): number | null {
  const joined = joinedCompany(view, tile);
  if (joined === SINGLE) return null;
  return withCell(view, tile, joined, () => {
    const other = otherNeighbour(view, tile, joined);
    if (other === null) return null;
    const { price, increment } = view;
    const [defunct, survivor] = price[joined]! <= price[other]! ? [joined, other] : [other, joined];
    const worth = price[survivor]! + (companySize(view, defunct) * increment[survivor]!) / 2;
    return worth < price[defunct]! ? survivor : defunct;
  });
}

/** 1008:a1da: the richest opponent has more than 35% of their wealth in a company. */
function richestOpponentBets(view: View, company: number): boolean {
  let richest = 0;
  let wealth = 0;
  view.wealth.forEach((w, i) => {
    if (i !== view.me && w > wealth) {
      richest = i;
      wealth = w;
    }
  });
  return (view.shares[richest]![company]! * view.price[company]!) / view.wealth[richest]! > 0.35;
}

/** Open edges a company of a given size should have to be worth buying. */
function wantedEdges(size: number): number {
  if (size === 2) return 5;
  if (size === 3) return 7;
  if (size === 4) return 8;
  if (size >= 5 && size <= 7) return 10;
  if (size >= 8 && size <= 10) return 15;
  return 0;
}

/** First part of 1008:a397: how much of the money should go into each company. */
function shareWeights(view: View, tiles: readonly TileCoord[], difficulty: Difficulty, rng: () => number): number[] {
  const { state, me, price, increment, shares } = view;
  const { cash } = state.players[me]!;
  const companies = companyNumbers(view);
  const last = companies.length;
  const weight = view.ids.map(() => 0.25);

  for (const c of [...companies].reverse()) {
    const p = price[c]!;
    if (p <= 0) continue;
    const size = companySize(view, c);
    const near = nearestCompany(view, c);
    if (near.distance < 2) {
      weight[c]! += p * 2 < price[near.company]! + increment[near.company]! * size ? 0.4 : 0.17;
    }
    const largest = Math.max(0, ...shares.map((s) => s[c]!));
    if (p * largest > cash * 0.6) weight[c]! -= 0.07;
    if (largest - shares[me]![c]! < cash / 3 / p) weight[c]! += 0.15;
    if (richestOpponentBets(view, c)) weight[c]! += 0.15;
    const wanted = wantedEdges(size);
    if (wanted > 0) {
      const edges = openEdges(view, c);
      if (edges < wanted) weight[c]! -= 0.08;
      if (edges < Math.floor((wanted * 2) / 3)) weight[c]! -= 0.1;
    }
  }

  // Mergers this player could bring about with the chits left in hand
  let bestMerger = 0;
  let lastTarget = 1;
  for (const tile of tiles) {
    const target = mergerTarget(view, tile);
    if (target === null) continue;
    lastTarget = target;
    const other = nearestCompany(view, target).company;
    weight[target]! += 0.15;
    weight[other]! += 0.07;
    const value = mergerValue(view, other, target, me);
    if (value > 0) weight[target]! += 0.15;
    bestMerger = Math.max(bestMerger, value);
  }
  if (bestMerger > 0) weight[lastTarget]! += 0.3;

  // Companies this player could extend
  for (const tile of tiles) {
    const joined = joinedCompany(view, tile);
    if (joined !== SINGLE) weight[joined]! += 0.45;
  }

  // The three cheapest companies
  const cheapest = companies.filter((c) => price[c]! > 0).sort((a, b) => price[a]! - price[b]!).slice(0, 3);
  for (const c of cheapest) {
    weight[c] = weight[c]! / 5 + weight[c]! + 0.2;
    // The original tests a left-over variable here, which always means the last company.
    if (richestOpponentBets(view, last)) weight[last]! += 0.1;
    if (weight[c] === 0) weight[c] = 0.15;
  }

  for (const c of companies) {
    if (companySize(view, c) > 44) weight[c] = 0;
    if (difficulty === 'dumb' && price[c]! > 0) weight[c]! *= Math.floor(rng() * 100) / 100 + 0.01;
    weight[c] = Math.max(0, weight[c]!);
    // Applies to inactive companies too, which is why computers rarely spend everything at once
    if (difficulty === 'smart') weight[c] = Math.exp(Math.exp(weight[c]!));
  }
  const total = companies.reduce((sum, c) => sum + weight[c]!, 0) || 1;
  return weight.map((w) => w / total);
}

export interface ShareTrades {
  sales: ShareSale[];
  purchases: SharePurchase[];
}

/**
 * 1008:a397: a computer sells everything it holds and buys anew by weight, up to three
 * rounds while $200 or more are left, then spends the rest in company order. Returned is
 * the net difference to what it held before.
 */
export function getBestShareTrades(
  state: GameState,
  playerIndex: number,
  difficulty: Difficulty = state.players[playerIndex]?.aiDifficulty ?? 'smart',
  rng: () => number = Math.random
): ShareTrades {
  const view = createView(state, playerIndex);
  const { price, limit } = view;
  const player = state.players[playerIndex]!;
  const tiles = player.hand.filter((t) => !t.isBlank && !t.blocked);
  const weight = shareWeights(view, tiles, difficulty, rng);
  const before = view.shares[playerIndex]!;
  const active = companyNumbers(view).filter((c) => price[c]! > 0);

  let cash = player.cash;
  const shares = view.ids.map(() => 0);
  const most = view.ids.map(() => 0);
  for (const c of active) {
    const own = before[c]!;
    most[c] = Math.max(own, own + limit - view.held[c]!);
    const allowance = getPurchaseAllowance(state, view.ids[c]!);
    most[c] = Math.max(0, Math.min(most[c]!, allowance + own));
    cash += own * price[c]!;
  }

  const buy = (c: number, wanted: number): void => {
    const count = Math.max(0, Math.min(wanted, most[c]! - shares[c]!));
    shares[c]! += count;
    cash -= count * price[c]!;
  };

  // 1008:a009: with a chit at hand that extends a company, go for a large share at once
  const canExtend = tiles.some((tile) => joinedCompany(view, tile) !== SINGLE);
  for (let round = 0; round < 3; round++) {
    for (const c of [...active].reverse()) {
      let wanted = Math.trunc((weight[c]! * cash) / price[c]!);
      if (canExtend) {
        if (wanted < limit * 0.6 && cash - ((price[c]! * 3) / 5) * limit > 0) {
          wanted = Math.floor((limit * 3) / 5);
        }
        if (wanted < (limit * 2) / 3 && cash - ((price[c]! * 2) / 3) * limit > 0) {
          wanted = Math.floor((limit * 2) / 3);
        }
      }
      buy(c, wanted);
    }
    if (cash < 200) break;
  }
  for (const c of active) buy(c, Math.trunc(cash / price[c]!));

  const trades: ShareTrades = { sales: [], purchases: [] };
  for (const c of active) {
    const companyId = view.ids[c]!;
    const change = shares[c]! - before[c]!;
    if (change < 0) trades.sales.push({ companyId, count: -change });
    if (change > 0) trades.purchases.push({ companyId, count: change });
  }
  return trades;
}

// ---------------------------------------------------------------------------
// Mergers
// ---------------------------------------------------------------------------

/**
 * 1048:0b6b: a computer trades all its shares if half the survivor's price is more than
 * 80% of the defunct price, and sells them all otherwise. It never keeps any.
 */
export function getBestMergerDisposition(
  state: GameState,
  playerIndex: number,
  defunctCompanyId: CompanyId
): ShareDispositionChoices {
  const held = state.players[playerIndex]?.shares[defunctCompanyId] ?? 0;
  const pending = state.pendingMerger;
  const survivorPrice = pending?.preMergerPrices[pending.survivingCompanyId ?? ''] ?? 0;
  const defunctPrice = pending?.preMergerPrices[defunctCompanyId] ?? 0;
  return survivorPrice / 2 > defunctPrice * 0.8
    ? { sell: 0, trade: held, hold: 0 }
    : { sell: held, trade: 0, hold: 0 };
}

// ---------------------------------------------------------------------------
// Whole turns and games
// ---------------------------------------------------------------------------

function currentShareholder(state: GameState): number {
  const pending = state.pendingMerger!;
  const id = pending.shareholderQueue[pending.currentShareholderIndex];
  return state.players.findIndex((p) => p.id === id);
}

function placeOrDiscard(state: GameState, difficulty: Difficulty | undefined, rng: () => number): GameState {
  const me = state.activePlayerIndex;
  const { place, discard, hand } = decideTile(state, me, difficulty, rng);
  const aged: GameState = {
    ...state,
    players: state.players.map((p, i): PlayerState => (i === me ? { ...p, hand } : p)),
  };
  if (place) return gameReducer(aged, { type: 'PLACE_TILE', coord: { row: place.row, col: place.col } });
  if (discard) {
    return gameReducer(aged, { type: 'DISCARD_DEAD_TILE', coord: { row: discard.row, col: discard.col } });
  }
  return gameReducer(aged, { type: 'END_TURN' });
}

/**
 * Plays the active player's turn to its end. If a merger needs a decision from a human
 * shareholder, it stops in phase 'dispose_merger_shares'; call it again afterwards.
 */
export function simulateAiTurn(
  state: GameState,
  difficulty?: Difficulty,
  rng: () => number = Math.random
): GameState {
  const { activePlayerIndex: me, turnNumber } = state;

  while (
    state.phase !== 'game_over' &&
    state.activePlayerIndex === me &&
    state.turnNumber === turnNumber
  ) {
    switch (state.phase) {
      case 'place_tile':
        state = placeOrDiscard(state, difficulty, rng);
        break;

      case 'choose_founding_company':
        state = gameReducer(state, {
          type: 'CHOOSE_FOUNDED_COMPANY',
          companyId: getBestFoundedCompany(state, state.pendingFounding!.availableCompanyIds),
        });
        break;

      case 'dispose_merger_shares': {
        const shareholder = currentShareholder(state);
        if (!state.players[shareholder]!.isAi) return state;
        state = gameReducer(state, {
          type: 'DISPOSE_MERGER_SHARES',
          choices: getBestMergerDisposition(
            state,
            shareholder,
            state.pendingMerger!.currentDefunctCompanyId!
          ),
        });
        break;
      }

      case 'buy_shares': {
        const { sales, purchases } = getBestShareTrades(state, me, difficulty, rng);
        if (sales.length > 0) state = gameReducer(state, { type: 'SELL_SHARES', sales });
        if (purchases.length > 0) state = gameReducer(state, { type: 'BUY_SHARES', purchases });
        state = gameReducer(state, { type: 'END_TURN' });
        break;
      }

      default:
        throw new Error(`Unhandled turn phase in AI turn: ${state.phase}`);
    }
  }
  return state;
}

/** Plays a game between computer players only. */
export function playFullGameAi(
  config: GameConfig,
  playerCount: number,
  seed?: number,
  maxTurns: number = 1000,
  defaultDifficulty: Difficulty = 'smart'
): GameState {
  const players = Array.from({ length: playerCount }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Bot ${i + 1}`,
    isAi: true,
    aiDifficulty: defaultDifficulty,
  }));
  const rng = seed !== undefined ? createRng(seed + 1) : Math.random;
  let state = createInitialGameState(config, players, seed);
  for (let turn = 0; state.phase !== 'game_over' && turn < maxTurns; turn++) {
    state = simulateAiTurn(state, undefined, rng);
  }
  return state;
}
