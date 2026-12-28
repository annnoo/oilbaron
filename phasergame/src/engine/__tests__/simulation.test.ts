/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { getBestMergerDisposition, simulateAiTurn } from '../ai';
import { createInitialGameState, DEFAULT_CONFIG } from '../config';
import { calculateNetWorth, getMaxPurchase } from '../market';
import { createRng } from '../random';
import { gameReducer } from '../reducer';
import type { GameAction, GameConfig, GameState, PlayerInput } from '../types';

/** Games per kind. For a long run: VITE_SIM_GAMES=300 npx vitest run simulation */
const GAMES = Number(import.meta.env.VITE_SIM_GAMES ?? 54);

const OPTION_SETS: Partial<GameConfig>[] = [
  {},
  { hardShareLimits: true, totalSharesPerCompany: 500 },
  { purchaseLimit: true, maxSharesPerPurchase: 100 },
  { randomSharePrices: true, randomDividends: true },
  { payDividends: false, startingCash: 250 },
  { boardRows: 26, boardCols: 26, handSize: 14 },
  { boardCols: 12, handSize: 3, startingCash: 100000 },
  { handSize: 1 },
  { hardShareLimits: true, purchaseLimit: true, randomDividends: true, totalSharesPerCompany: 700, handSize: 10 },
];

const worth = (s: GameState) =>
  s.players.reduce((n, p) => n + calculateNetWorth(p, s.companies, s.config.companies), 0);
const held = (s: GameState, id: string) => s.players.reduce((n, p) => n + p.shares[id]!, 0);

/** How many shares of each company an action must add to what all players hold together. */
function expectedShareChange(before: GameState, action: GameAction): Record<string, number> {
  switch (action.type) {
    case 'BUY_SHARES':
      return Object.fromEntries(action.purchases.map((p) => [p.companyId, p.count]));
    case 'SELL_SHARES':
      return Object.fromEntries(action.sales.map((p) => [p.companyId, -p.count]));
    case 'CHOOSE_FOUNDED_COMPANY':
      return { [action.companyId]: 10 };
    case 'DISPOSE_MERGER_SHARES': {
      const { currentDefunctCompanyId, survivingCompanyId } = before.pendingMerger!;
      const { sell, trade } = action.choices;
      const room = before.config.hardShareLimits ? before.companies[survivingCompanyId!]!.availableShares : Infinity;
      return {
        [currentDefunctCompanyId!]: -(sell + trade),
        [survivingCompanyId!]: Math.min(Math.floor(trade / 2), room),
      };
    }
    default:
      return {};
  }
}

/** Throws if anything about the state does not add up. Plain checks: this runs very often. */
function check(before: GameState, action: GameAction, s: GameState): void {
  const fail = (what: string): never => {
    throw new Error(`${what} after ${JSON.stringify(action)} in turn ${s.turnNumber}`);
  };
  const { boardRows, boardCols, totalSharesPerCompany, allowBlanks } = s.config;
  const change = expectedShareChange(before, action);
  const cells = s.board.flat();
  for (const c of Object.values(s.companies)) {
    const now = held(s, c.id);
    if (now - held(before, c.id) !== (change[c.id] ?? 0)) fail(`${c.id}: wrong change in shares held`);
    if (s.phase !== 'dispose_merger_shares' && s.phase !== 'choose_founding_company') {
      if (c.size !== cells.filter((x) => x.type === 'company' && x.companyId === c.id).length) fail(`${c.id}: wrong size`);
      if (c.availableShares !== Math.max(0, totalSharesPerCompany - now)) fail(`${c.id}: wrong shares available`);
    }
  }
  for (const p of s.players) {
    if (!(p.cash > -1e-6) || !Number.isFinite(p.cash)) fail(`${p.name} has $${p.cash}`);
    if (Object.values(p.shares).some((n) => !Number.isInteger(n) || n < 0)) fail(`${p.name}: bad share count`);
    if (p.hand.length > s.config.handSize) fail(`${p.name} has too many chits`);
  }
  if ((action.type === 'BUY_SHARES' || action.type === 'SELL_SHARES') && Math.abs(worth(s) - worth(before)) > 1e-3) {
    fail('Trading at market price changed the total wealth');
  }
  if (!allowBlanks) {
    // Every square is exactly one of: in the pool, in a hand, on the board, discarded
    const loose = [...s.tilePool, ...s.players.flatMap((p) => p.hand)];
    const seen = new Set(loose.map((t) => t.row * 100 + t.col));
    const used = cells.filter((c) => c.type !== 'empty').length;
    if (seen.size !== loose.length || loose.length + used !== boardRows * boardCols) fail('Chits do not add up');
    if (loose.some((t) => s.board[t.row]![t.col]!.type !== 'empty')) fail('A chit in play is already on the board');
  }
}

function checkedReplay(start: GameState, end: GameState): void {
  let s = start;
  for (const action of end.history) {
    const next = gameReducer(s, action);
    check(s, action, next);
    s = next;
  }
  expect(s.players.map((p) => [p.cash, p.shares])).toEqual(end.players.map((p) => [p.cash, p.shares]));
  expect(s.phase).toBe('game_over');
  // One chit per turn, then half a round of empty hands at most
  const { boardRows, boardCols, handSize } = s.config;
  expect(s.turnNumber).toBeLessThanOrEqual(boardRows * boardCols + s.players.length * handSize);
  expect(s.finalStandings!.some((f) => f.rank === 1)).toBe(true);
}

/** A turn of a human who does anything the rules allow, at random. */
function randomTurn(state: GameState, rng: () => number): GameState {
  const pick = (n: number) => Math.floor(rng() * n);
  const me = state.activePlayerIndex;
  let s = state;
  const attempt = (action: GameAction): boolean => {
    try {
      s = gameReducer(s, action);
      return true;
    } catch {
      return false;
    }
  };
  const hand = [...s.players[me]!.hand].sort(() => rng() - 0.5);
  if (hand.length === 0) return gameReducer(s, { type: 'END_TURN' });
  const placed = pick(10) > 0 && hand.some((t) =>
    t.isBlank
      ? attempt({
          type: 'PLACE_BLANK_TILE', blankTileCoord: t,
          targetCoord: { row: pick(s.config.boardRows), col: pick(s.config.boardCols) },
        })
      : attempt({ type: 'PLACE_TILE', coord: { row: t.row, col: t.col } }));
  if (!placed) s = gameReducer(s, { type: 'DISCARD_DEAD_TILE', coord: { row: hand[0]!.row, col: hand[0]!.col } });
  if (s.phase === 'choose_founding_company') {
    const ids = s.pendingFounding!.availableCompanyIds;
    s = gameReducer(s, { type: 'CHOOSE_FOUNDED_COMPANY', companyId: ids[pick(ids.length)]! });
  }
  s = settleMerger(s, rng);
  const ids = Object.keys(s.companies).filter((id) => s.companies[id]!.isActive);
  for (let i = 0; i < 3 && ids.length > 0; i++) {
    const companyId = ids[pick(ids.length)]!;
    const owned = s.players[me]!.shares[companyId]!;
    if (pick(3) === 0) s = gameReducer(s, { type: 'SELL_SHARES', sales: [{ companyId, count: pick(owned + 1) }] });
    else s = gameReducer(s, { type: 'BUY_SHARES', purchases: [{ companyId, count: pick(getMaxPurchase(s, companyId) + 1) }] });
  }
  return gameReducer(s, { type: 'END_TURN' });
}

function settleMerger(s: GameState, rng: () => number): GameState {
  while (s.phase === 'dispose_merger_shares') {
    const { shareholderQueue, currentShareholderIndex, currentDefunctCompanyId } = s.pendingMerger!;
    const index = s.players.findIndex((p) => p.id === shareholderQueue[currentShareholderIndex]);
    const player = s.players[index]!;
    const owned = player.shares[currentDefunctCompanyId!]!;
    const sell = Math.floor(rng() * (owned + 1));
    const trade = Math.floor(rng() * (owned - sell + 1));
    s = gameReducer(s, {
      type: 'DISPOSE_MERGER_SHARES',
      choices: player.isAi
        ? getBestMergerDisposition(s, index, currentDefunctCompanyId!)
        : { sell, trade, hold: owned - sell - trade },
    });
  }
  return s;
}

function playGame(n: number, kind: 'computer' | 'mixed'): void {
  const count = (n % 6) + 1;
  const rng = createRng(1000 + n);
  // The option set changes slower than the player count, so all pairs come up
  let config: GameConfig = { ...DEFAULT_CONFIG, ...OPTION_SETS[Math.floor(n / 6) % OPTION_SETS.length] };
  if (kind === 'mixed' && n % 2 === 0) config = { ...config, allowBlanks: true };
  const players = Array.from({ length: count }, (_, i): PlayerInput => ({
    name: `P${i + 1}`,
    isAi: kind === 'computer' || (!config.allowBlanks && i % 2 === 1),
    aiDifficulty: rng() < 0.5 ? 'dumb' : 'smart',
  }));
  const start = createInitialGameState(config, players, n);
  let s = start;
  for (let turn = 0; s.phase !== 'game_over'; turn++) {
    if (turn > 1000) throw new Error(`Game ${n} does not end`);
    const before = s;
    if (s.players[s.activePlayerIndex]!.isAi) {
      do s = settleMerger(simulateAiTurn(s, undefined, rng), rng);
      while (s.phase !== 'game_over' && s.turnNumber === before.turnNumber);
    } else {
      s = randomTurn(s, rng);
    }
  }
  checkedReplay(start, s);
}

describe('Whole games', () => {
  it(`${GAMES} computer-only games end and add up`, () => {
    for (let n = 0; n < GAMES; n++) playGame(n, 'computer');
  }, 600_000);

  it(`${GAMES} games with humans playing at random, half of them with blanks`, () => {
    for (let n = 0; n < GAMES; n++) playGame(n, 'mixed');
  }, 600_000);
});
