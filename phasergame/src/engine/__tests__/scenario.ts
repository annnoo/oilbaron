import { parseSquare } from '../board';
import { createInitialGameState, DEFAULT_CONFIG } from '../config';
import { gameReducer } from '../reducer';
import type { CompanyId, GameAction, GameConfig, GameState, HandTile } from '../types';

export const sq = (name: string): { row: number; col: number } => parseSquare(name)!;

export interface Scenario {
  config?: Partial<GameConfig>;
  /** Squares by name: a company id, 'single' or 'discarded' */
  board?: Record<string, CompanyId>;
  players: { cash?: number; shares?: Record<CompanyId, number>; hand?: string[]; ai?: 'dumb' | 'smart' }[];
}

/**
 * Sets up a position by square names. "BNK" in a hand is a blank. Hands not given are kept
 * as dealt; chits given to one player are removed from the pool and the other hands.
 */
export function position({ config, board = {}, players }: Scenario): GameState {
  let state = createInitialGameState(
    { ...DEFAULT_CONFIG, ...config },
    players.map((p, i) => ({ name: `Player${i + 1}`, isAi: Boolean(p.ai), aiDifficulty: p.ai })),
    7
  );
  const taken = new Set([...Object.keys(board), ...players.flatMap((p) => p.hand ?? [])].map((s) => {
    const c = parseSquare(s);
    return c ? `${c.row},${c.col}` : s;
  }));
  const free = <T extends { row: number; col: number }>(t: T): boolean => !taken.has(`${t.row},${t.col}`);
  const cells = state.board.map((r) => [...r]);
  for (const [name, what] of Object.entries(board)) {
    const { row, col } = sq(name);
    cells[row]![col] =
      what === 'single' ? { type: 'unincorporated' }
        : what === 'discarded' ? { type: 'discarded' }
          : { type: 'company', companyId: what };
  }
  state = {
    ...state,
    board: cells,
    tilePool: state.tilePool.filter(free),
    players: state.players.map((p, i) => {
      const given = players[i]!;
      const hand = given.hand
        ? given.hand.map((name, slot): HandTile =>
            name === 'BNK'
              ? { row: -1, col: -(i * 20 + slot + 100), isBlank: true, slot, age: 1 }
              : { ...sq(name), slot, age: 1 })
        : p.hand.filter(free);
      return { ...p, hand, cash: given.cash ?? p.cash, shares: { ...p.shares, ...given.shares } };
    }),
  };
  for (const id of Object.keys(state.companies)) {
    const size = cells.flat().filter((c) => c.type === 'company' && c.companyId === id).length;
    const held = state.players.reduce((n, p) => n + p.shares[id]!, 0);
    state.companies[id] = {
      ...state.companies[id]!,
      size,
      isActive: size > 0,
      availableShares: Math.max(0, state.config.totalSharesPerCompany - held),
    };
  }
  return state;
}

export const play = (state: GameState, ...actions: GameAction[]): GameState => actions.reduce(gameReducer, state);
export const place = (name: string): GameAction => ({ type: 'PLACE_TILE', coord: sq(name) });
export const discard = (name: string): GameAction => ({ type: 'DISCARD_DEAD_TILE', coord: sq(name) });
export const found = (companyId: CompanyId): GameAction => ({ type: 'CHOOSE_FOUNDED_COMPANY', companyId });
export const dispose = (sell: number, trade: number, hold: number): GameAction => ({
  type: 'DISPOSE_MERGER_SHARES', choices: { sell, trade, hold },
});
export const END: GameAction = { type: 'END_TURN' };
