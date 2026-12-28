import { decideTile, getBestFoundedCompany, getBestMergerDisposition, getBestShareTrades } from '../ai';
import { formatSquare, parseSquare } from '../board';
import { CLASSIC_COMPANIES, createInitialGameState, DEFAULT_CONFIG } from '../config';
import { gameReducer, getSharePrices } from '../reducer';
import type { GameState, HandTile } from '../types';

/**
 * A computer-only game recorded from the running original (OILBARON.EXE 1.2): the settings,
 * the chits as they were drawn, and what changed in every turn.
 */
export interface RecordedGame {
  name: string;
  config: {
    chits: number; L: number; N: number; cash: number; limit: number; purch: number;
    payDiv: number; randDiv: number; randShr: number; purchOn: number; hard: number;
  };
  /** 2 = Dumb, 3 = Smart */
  types: number[];
  hands: string[][];
  /** Base price, dividend base and dividend growth, if they were rolled at random */
  companies?: [number, number, number][];
  turns: {
    draw?: string[];
    /** Square placed, or discarded if it starts with "-" */
    move?: string;
    /** Player index, cash and shares after the turn, for players where something changed */
    players?: [number, number, number[]][];
    prices?: number[];
  }[];
  ended: boolean;
}

function startState(game: RecordedGame): GameState {
  const c = game.config;
  const state = createInitialGameState(
    {
      ...DEFAULT_CONFIG,
      boardCols: c.L,
      boardRows: c.N,
      handSize: c.chits,
      startingCash: c.cash,
      totalSharesPerCompany: c.limit,
      maxSharesPerPurchase: c.purch,
      payDividends: c.payDiv === 1,
      purchaseLimit: c.purchOn === 1,
      hardShareLimits: c.hard === 1,
      companies: CLASSIC_COMPANIES.map((def, i) => {
        const rolled = game.companies?.[i];
        if (!rolled) return def;
        const [basePrice, dividendBase, dividendDelta] = rolled;
        return { ...def, basePrice, ...(c.randDiv === 1 && { dividendBase, dividendDelta }) };
      }),
    },
    game.types.map((type, i) => ({
      name: `Player${i + 1}`,
      isAi: true,
      aiDifficulty: type === 2 ? ('dumb' as const) : ('smart' as const),
    })),
    1
  );
  return {
    ...state,
    players: state.players.map((p, i) => ({
      ...p,
      hand: game.hands[i]!.map((sq, slot): HandTile => ({ ...parseSquare(sq)!, slot, age: 1 })),
    })),
    tilePool: game.turns.flatMap((t) => t.draw ?? []).map((sq) => parseSquare(sq)!),
  };
}

export interface ReplayResult {
  turns: number;
  problems: string[];
  final: GameState;
}

/**
 * Plays a recorded game through the engine and compares every turn. Smart players decide
 * for themselves; Dumb ones roll dice, so their recorded moves and trades are fed in.
 */
export function replay(
  game: RecordedGame,
  maxProblems = 5,
  onTurn?: (state: GameState) => void
): ReplayResult {
  let state = startState(game);
  const problems: string[] = [];
  const expected = game.types.map(() => ({ cash: game.config.cash, shares: Array<number>(8).fill(0) }));
  let prices: number[] = Array<number>(8).fill(0);
  const ids = state.config.companies.map((c) => c.id);

  for (let n = 0; n < game.turns.length; n++) {
    const turn = game.turns[n]!;
    const report = (what: string): void => { problems.push(`${game.name} turn ${n}: ${what}`); };
    for (const [i, cash, shares] of turn.players ?? []) expected[i] = { cash, shares };
    prices = turn.prices ?? prices;
    const me = state.activePlayerIndex;

    if (turn.move === undefined) {
      if (state.phase !== 'game_over') report(`expected the game to be over, phase is ${state.phase}`);
    } else {
      if (state.phase !== 'place_tile') { report(`expected a turn, phase is ${state.phase}`); break; }
      const discards = turn.move.startsWith('-');
      const coord = parseSquare(turn.move.replace('-', ''))!;
      if (game.types[me] === 3) {
        const decision = decideTile(state, me);
        const chosen = decision.place
          ? formatSquare(decision.place)
          : `-${formatSquare(decision.discard!)}`;
        if (chosen !== turn.move) report(`chit ${chosen}, original played ${turn.move}`);
        state = {
          ...state,
          players: state.players.map((p, i) => (i === me ? { ...p, hand: decision.hand } : p)),
        };
      }
      state = gameReducer(state, { type: discards ? 'DISCARD_DEAD_TILE' : 'PLACE_TILE', coord });
      if (state.phase === 'choose_founding_company') {
        const companyId = getBestFoundedCompany(state, state.pendingFounding!.availableCompanyIds);
        state = gameReducer(state, { type: 'CHOOSE_FOUNDED_COMPANY', companyId });
      }
      while (state.phase === 'dispose_merger_shares') {
        const pending = state.pendingMerger!;
        const id = pending.shareholderQueue[pending.currentShareholderIndex];
        const choices = getBestMergerDisposition(
          state, state.players.findIndex((p) => p.id === id), pending.currentDefunctCompanyId!
        );
        state = gameReducer(state, { type: 'DISPOSE_MERGER_SHARES', choices });
      }
      const now = getSharePrices(state);
      const { sales, purchases } =
        game.types[me] === 3
          ? getBestShareTrades(state, me)
          : ids.reduce<{ sales: { companyId: string; count: number }[]; purchases: { companyId: string; count: number }[] }>(
              (acc, companyId, c) => {
                const change = expected[me]!.shares[c]! - state.players[me]!.shares[companyId]!;
                if (change < 0 && now[companyId]! > 0) acc.sales.push({ companyId, count: -change });
                if (change > 0) acc.purchases.push({ companyId, count: change });
                return acc;
              },
              { sales: [], purchases: [] }
            );
      if (sales.length > 0) state = gameReducer(state, { type: 'SELL_SHARES', sales });
      if (purchases.length > 0) state = gameReducer(state, { type: 'BUY_SHARES', purchases });
    }

    onTurn?.(state);
    const actualPrices = Object.values(getSharePrices(state));
    if (actualPrices.some((p, c) => Math.abs(p - prices[c]!) > 0.001)) {
      report(`prices ${actualPrices.join(' ')}, original ${prices.join(' ')}`);
    }
    state.players.forEach((p, i) => {
      const shares = ids.map((id) => p.shares[id]);
      if (shares.join() !== expected[i]!.shares.join()) {
        report(`${p.name} holds ${shares.join(' ')}, original ${expected[i]!.shares.join(' ')}`);
      }
      if (Math.abs(p.cash - expected[i]!.cash) > 0.01) {
        report(`${p.name} has $${p.cash.toFixed(4)}, original $${expected[i]!.cash}`);
      }
    });
    if (problems.length >= maxProblems) return { turns: n + 1, problems, final: state };
    if (turn.move !== undefined) state = gameReducer(state, { type: 'END_TURN' });
  }
  return { turns: game.turns.length, problems, final: state };
}
