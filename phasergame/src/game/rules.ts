/**
 * The only file in the presentation layer that talks to the rules engine.
 *
 * Everything the player reads (prices, limits, bonuses, what a move will do) is
 * obtained by asking the engine or by trying the move on a copy of the state, so
 * a corrected engine rule shows up on screen without touching the UI.
 */
import { classifyMove, formatSquare, getAdjacentCoords } from '../engine/board';
import { DEFAULT_CONFIG, OPTION_LIMITS, createInitialGameState } from '../engine/config';
import { calculateCompanyDividend, calculateNetWorth, calculateSharePrice, getMaxPurchase } from '../engine/market';
import { gameReducer } from '../engine/reducer';
import { getBestMergerDisposition, simulateAiTurn } from '../engine/ai';
import type {
  CompanyDefinition,
  CompanyId,
  GameAction,
  GameConfig,
  GameState,
  MergerReport,
  PlayerInit,
  PlayerState,
  TileCoord,
} from '../engine/types';

export type { CompanyDefinition, CompanyId, GameAction, GameConfig, GameState, MergerReport, PlayerInit, PlayerState, TileCoord };
/** Square names as in the original: column letter, then row number. */
export const formatCoord = formatSquare;

export const key = (c: TileCoord): string => `${c.row},${c.col}`;
export const sameTile = (a: TileCoord, b: TileCoord): boolean =>
  a.row === b.row && a.col === b.col && Boolean(a.isBlank) === Boolean(b.isBlank);

export function newGame(config: GameConfig, players: PlayerInit[], seed?: number): GameState {
  return createInitialGameState(config, players, seed);
}
export const defaultConfig = (): GameConfig => ({ ...DEFAULT_CONFIG });

export const apply = (s: GameState, a: GameAction): GameState => gameReducer(s, a);

/** Apply an action, or return null when the engine refuses it. */
export function tryApply(s: GameState, a: GameAction): { state: GameState } | { error: string } {
  try {
    return { state: gameReducer(s, a) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export const activePlayer = (s: GameState): PlayerState => s.players[s.activePlayerIndex]!;
export const defs = (s: GameState): CompanyDefinition[] => s.config.companies;
export const def = (s: GameState, id: CompanyId): CompanyDefinition =>
  s.config.companies.find((c) => c.id === id)!;
export const companyName = (s: GameState, id: CompanyId): string => s.companies[id]?.name ?? def(s, id)?.name ?? id;
export const activeCompanies = (s: GameState): CompanyDefinition[] => defs(s).filter((d) => s.companies[d.id]?.isActive);

export const price = (s: GameState, id: CompanyId): number =>
  s.companies[id]?.isActive ? calculateSharePrice(def(s, id), s.companies[id]!.size) : 0;
export const priceAt = (s: GameState, id: CompanyId, size: number): number => calculateSharePrice(def(s, id), size);
export const dividend = (s: GameState, id: CompanyId): number =>
  s.companies[id]?.isActive ? calculateCompanyDividend(def(s, id), s.companies[id]!.size) : 0;
export const dividendAt = (s: GameState, id: CompanyId, size: number): number => calculateCompanyDividend(def(s, id), size);
export const worth = (s: GameState, p: PlayerState): number => calculateNetWorth(p, s.companies, s.config.companies);
export const shareholders = (s: GameState, id: CompanyId): PlayerState[] =>
  s.players.filter((p) => (p.shares[id] ?? 0) > 0).sort((a, b) => (b.shares[id] ?? 0) - (a.shares[id] ?? 0));
export const ranking = (s: GameState): PlayerState[] => [...s.players].sort((a, b) => worth(s, b) - worth(s, a));
/** Rank by wealth; equal wealth shares a rank. */
export const rankOf = (s: GameState, id: string): number => {
  const final = s.finalStandings?.find((x) => x.playerId === id);
  if (final) return final.rank;
  const mine = worth(s, s.players.find((p) => p.id === id)!);
  return 1 + s.players.filter((p) => worth(s, p) > mine).length;
};

/** The person the game is waiting for: a shareholder during a merger, otherwise the player on turn. */
export function decider(s: GameState): PlayerState {
  const pm = s.pendingMerger;
  if (s.phase === 'dispose_merger_shares' && pm) {
    const p = s.players.find((x) => x.id === pm.shareholderQueue[pm.currentShareholderIndex]);
    if (p) return p;
  }
  return activePlayer(s);
}

/* ---------- shares ---------- */

export function maxBuy(s: GameState, id: CompanyId): number {
  return s.phase === 'buy_shares' ? getMaxPurchase(s, id) : 0;
}
export function maxSell(s: GameState, id: CompanyId): number {
  if (s.phase !== 'buy_shares' || price(s, id) <= 0) return 0;
  return activePlayer(s).shares[id] ?? 0;
}
/** Why the player cannot buy (more) of a company, in plain words. */
export function whyNoBuy(s: GameState, id: CompanyId): string {
  const c = s.companies[id];
  if (!c?.isActive) return 'This company is not on the board, so its shares cannot be traded.';
  if (s.phase !== 'buy_shares') return 'Place or discard a chit first. Then the share market opens.';
  if (c.availableShares <= 0) return 'Every share is already owned. You can only buy when somebody sells.';
  if (activePlayer(s).cash < price(s, id)) return 'You do not have enough cash for one share.';
  return 'You have reached the purchase limit for this turn.';
}

/** Most old shares that can be traded in without some of them being sold instead. */
export function maxTrade(s: GameState): number {
  const pm = s.pendingMerger;
  if (!pm?.currentDefunctCompanyId || !pm.survivingCompanyId) return 0;
  const own = decider(s).shares[pm.currentDefunctCompanyId] ?? 0;
  return s.config.hardShareLimits ? Math.min(own, s.companies[pm.survivingCompanyId]!.availableShares * 2) : own;
}

/* ---------- previews ---------- */

export type MoveKind = 'lone' | 'grow' | 'found' | 'merge' | 'blocked';
export interface MergeLoss {
  defunct: CompanyId;
  oldPrice: number;
  bonuses: { playerId: string; amount: number; shares: number }[];
}
export interface MovePreview {
  kind: MoveKind;
  at: TileCoord;
  /** Plain-language reason when the move is not allowed. */
  reason?: string;
  company?: CompanyId;
  sizeBefore?: number;
  sizeAfter?: number;
  priceBefore?: number;
  priceAfter?: number;
  /** Change in the current player's worth caused by the price move alone. */
  gain?: number;
  foundable?: CompanyId[];
  founderShares?: number;
  survivor?: CompanyId;
  losses?: MergeLoss[];
  joined?: CompanyId[];
}

export const placeAction = (tile: TileCoord, at: TileCoord): GameAction =>
  tile.isBlank
    ? { type: 'PLACE_BLANK_TILE', blankTileCoord: tile, targetCoord: { row: at.row, col: at.col } }
    : { type: 'PLACE_TILE', coord: tile };

const list = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

function blockedReason(s: GameState, at: TileCoord): string {
  const cell = s.board[at.row]?.[at.col];
  if (!cell) return 'That spot is outside the field.';
  if (cell.type !== 'empty' && cell.type !== 'discarded') return 'That square already has a well on it.';
  if (classifyMove(s.board, at, s.companies).type === 'founding')
    return `It would found a new company, but all ${defs(s).length} are on the field already. Discard it, or keep it: it works again once a company has been taken over.`;
  return 'The rules do not allow a well here right now.';
}

/** Try a move on a copy of the game and describe the outcome. */
export function previewMove(s: GameState, tile: TileCoord, at: TileCoord): MovePreview {
  const res = tryApply(s, placeAction(tile, at));
  if ('error' in res) return { kind: 'blocked', at, reason: blockedReason(s, at) };
  const me = activePlayer(s);
  let next = res.state;

  if (next.phase === 'choose_founding_company' && next.pendingFounding) {
    const ids = next.pendingFounding.availableCompanyIds;
    const first = ids[0]!;
    const f = tryApply(next, { type: 'CHOOSE_FOUNDED_COMPANY', companyId: first });
    const founded = 'state' in f ? f.state : next;
    return {
      kind: 'found',
      at,
      foundable: ids,
      sizeAfter: founded.companies[first]?.size ?? next.pendingFounding.connectedCoords.length,
      founderShares: (activePlayer(founded).shares[first] ?? 0) - (me.shares[first] ?? 0),
    };
  }

  const move = classifyMove(s.board, at, s.companies);
  if (move.type === 'merger') {
    // Everybody keeps their shares in this rehearsal; the engine's merger reports hold the bonuses.
    next = finishMergers(next);
    const losses: MergeLoss[] = (next.mergerReports ?? []).slice(s.mergerReports?.length ?? 0).map((r) => ({
      defunct: r.defunctCompanyId,
      oldPrice: r.defunctPrice,
      bonuses: r.players.filter((p) => p.bonus > 0).map((p) => ({ playerId: p.playerId, amount: p.bonus, shares: p.shares })),
    }));
    const cell = next.board[at.row]![at.col]!;
    const survivor = cell.type === 'company' ? cell.companyId : move.participatingCompanyIds[0]!;
    return {
      kind: 'merge',
      at,
      joined: move.participatingCompanyIds,
      survivor,
      losses,
      sizeBefore: s.companies[survivor]!.size,
      sizeAfter: next.companies[survivor]!.size,
      priceBefore: price(s, survivor),
      priceAfter: price(next, survivor),
    };
  }

  const grown = defs(s).find((d) => (next.companies[d.id]?.size ?? 0) > (s.companies[d.id]?.size ?? 0));
  if (grown) {
    const a = price(s, grown.id);
    const b = price(next, grown.id);
    return {
      kind: 'grow',
      at,
      company: grown.id,
      sizeBefore: s.companies[grown.id]!.size,
      sizeAfter: next.companies[grown.id]!.size,
      priceBefore: a,
      priceAfter: b,
      gain: (b - a) * (me.shares[grown.id] ?? 0),
    };
  }
  return { kind: 'lone', at };
}

/** Plays a running merger to its end with everybody keeping their old shares. */
function finishMergers(s: GameState): GameState {
  for (let i = 0; i < 60 && s.phase === 'dispose_merger_shares'; i++) {
    const own = decider(s).shares[s.pendingMerger!.currentDefunctCompanyId!] ?? 0;
    const r = tryApply(s, { type: 'DISPOSE_MERGER_SHARES', choices: { sell: 0, trade: 0, hold: own } });
    if ('error' in r) break;
    s = r.state;
  }
  return s;
}

export function canPlay(s: GameState, tile: TileCoord): boolean {
  if (s.phase !== 'place_tile') return false;
  if (!tile.isBlank) return 'state' in tryApply(s, placeAction(tile, tile));
  return blankTargets(s, tile).length > 0;
}
export function blankTargets(s: GameState, tile: TileCoord): TileCoord[] {
  const out: TileCoord[] = [];
  for (let row = 0; row < s.config.boardRows; row++)
    for (let col = 0; col < s.config.boardCols; col++)
      if ('state' in tryApply(s, placeAction(tile, { row, col }))) out.push({ row, col });
  return out;
}
export const discardAction = (tile: TileCoord): GameAction => ({ type: 'DISCARD_DEAD_TILE', coord: tile });
/** No chit left to place or discard: only possible with very small hands. */
export const emptyHanded = (s: GameState): boolean => s.phase === 'place_tile' && activePlayer(s).hand.length === 0;
export const canDiscard = (s: GameState, tile: TileCoord): boolean =>
  s.phase === 'place_tile' && 'state' in tryApply(s, discardAction(tile));

/** Free squares where one more chit would merge companies; the cheapest company comes first. */
export function mergerSpots(s: GameState): { at: TileCoord; companies: CompanyId[] }[] {
  const out: { at: TileCoord; companies: CompanyId[] }[] = [];
  s.board.forEach((r, row) =>
    r.forEach((cell, col) => {
      if (cell.type !== 'empty') return;
      const ids = new Set<CompanyId>();
      for (const n of getAdjacentCoords({ row, col }, s.board.length, r.length)) {
        const c = s.board[n.row]![n.col]!;
        if (c.type === 'company') ids.add(c.companyId);
      }
      if (ids.size >= 2) out.push({ at: { row, col }, companies: [...ids].sort((a, b) => price(s, a) - price(s, b)) });
    }),
  );
  return out;
}

export const discardedSquares = (s: GameState): TileCoord[] =>
  s.board.flatMap((r, row) => r.flatMap((c, col) => (c.type === 'discarded' ? [{ row, col }] : [])));

/* ---------- computer players ---------- */

/** The engine plays a computer's turn at once; we replay the actions it chose one at a time. */
export function planComputerTurn(s: GameState): { actions: GameAction[]; final: GameState } {
  const final = simulateAiTurn(s);
  return { actions: final.history.slice(s.history.length), final };
}
/**
 * While choosing, a computer notes on its chits which ones to hold back next turn. Those
 * notes are not part of any action, so they are copied from the engine's own result.
 */
export function withChitNotes(s: GameState, final: GameState, playerId: string): GameState {
  // Alone at the table, the player's next turn has already begun and aged every chit by one.
  const extra = s.players.length === 1 ? 1 : 0;
  const notes = new Map(final.players.find((p) => p.id === playerId)!.hand.map((t) => [key(t), (t.age ?? 0) - extra]));
  return {
    ...s,
    players: s.players.map((p) => (p.id === playerId ? { ...p, hand: p.hand.map((t) => (notes.has(key(t)) ? { ...t, age: notes.get(key(t)) } : t)) } : p)),
  };
}
export function computerDisposal(s: GameState): GameAction {
  const pm = s.pendingMerger!;
  const i = s.players.findIndex((p) => p.id === decider(s).id);
  return { type: 'DISPOSE_MERGER_SHARES', choices: getBestMergerDisposition(s, i, pm.currentDefunctCompanyId!) };
}

/** Whole dollars stay short, everything else is shown with cents. */
export const money = (n: number): string => {
  const cents = Math.round(Math.abs(n) * 100);
  return `${n < 0 && cents ? '-' : ''}$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
};
/** Prices and dividends of one share always carry their cents. */
export const rate = (n: number): string => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const num = (n: number): string => n.toLocaleString('en-US');
/** Short form for narrow places: 9,500 stays, 50,010 becomes 50K. */
export const short = (n: number): string =>
  Math.abs(n) < 10_000 ? num(n) : new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 }).format(n);
export const joinNames = list;

/** Price of the surviving company once the running merger is finished. */
export function survivorPriceAfter(s: GameState): number {
  const id = s.pendingMerger?.survivingCompanyId;
  if (!id) return 0;
  // It may itself be taken over in the next step of the same merger; then its present price counts.
  return price(finishMergers(s), id) || price(s, id);
}

/** Why the game stopped, in plain words. */
export function endReason(s: GameState): string {
  const on = activeCompanies(s);
  if (on.length === 1 && s.tilePool.length > 0) return `${on[0]!.name} is the only company left, and no new one can be founded.`;
  return 'All chits have been drawn, and the last turns have been played.';
}

/* ---------- options ---------- */

/** What the original's Options dialog accepts. */
export const LIMITS = {
  chits: OPTION_LIMITS.handSize,
  size: OPTION_LIMITS.boardCols,
  cash: OPTION_LIMITS.startingCash,
  shares: OPTION_LIMITS.totalSharesPerCompany,
  purchase: OPTION_LIMITS.maxSharesPerPurchase,
};
export const purchaseCap = (c: GameConfig): number | null => (c.purchaseLimit ? c.maxSharesPerPurchase : null);
