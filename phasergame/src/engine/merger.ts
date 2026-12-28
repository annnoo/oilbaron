import type {
  CellState,
  CompanyDefinition,
  CompanyId,
  CompanyState,
  PlayerState,
  ShareDispositionChoices,
  TileCoord,
} from './types';

export interface MergerPair {
  survivorId: CompanyId;
  defunctId: CompanyId;
}

export interface ShareDispositionValidation {
  valid: boolean;
  reason?: string;
}

export interface ShareDispositionResult {
  player: PlayerState;
  survivorCompany: CompanyState;
  cashReceived: number;
  sharesReceived: number;
}

function cellCompany(
  board: readonly (readonly CellState[])[],
  row: number,
  col: number
): CompanyId | null {
  const cell = board[row]?.[col];
  return cell?.type === 'company' ? cell.companyId : null;
}

/**
 * The company a newly placed square joins (1008:1abd): the neighbour with the highest share
 * price. On equal prices the first one wins, looking left, up, down, right.
 */
export function findJoinedCompany(
  board: readonly (readonly CellState[])[],
  { row, col }: TileCoord,
  prices: Readonly<Record<CompanyId, number>>
): CompanyId | null {
  let joined: CompanyId | null = null;
  let best = 0;
  for (const [dr, dc] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
    const id = cellCompany(board, row + dr, col + dc);
    if (id !== null && (prices[id] ?? 0) > best) {
      joined = id;
      best = prices[id]!;
    }
  }
  return joined;
}

/**
 * Finds the next two companies to merge around a square (1008:2448). With several other
 * companies next to it, the last one looking up, down, left, right is merged first. The
 * lower share price goes under; on equal prices it is the square's own company. Nobody
 * gets to choose. Returns null when nothing is left to merge.
 */
export function findNextMerger(
  board: readonly (readonly CellState[])[],
  { row, col }: TileCoord,
  prices: Readonly<Record<CompanyId, number>>
): MergerPair | null {
  const own = cellCompany(board, row, col);
  if (own === null) return null;
  let other: CompanyId | null = null;
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
    const id = cellCompany(board, row + dr, col + dc);
    if (id !== null && id !== own) other = id;
  }
  if (other === null) return null;
  return (prices[own] ?? 0) > (prices[other] ?? 0)
    ? { survivorId: own, defunctId: other }
    : { survivorId: other, defunctId: own };
}

/** Bonus for the largest shareholder of a company that goes under (1048:0bd8). */
export function calculateMajorityBonus(definition: CompanyDefinition, sharePrice: number): number {
  switch (definition.tier) {
    case 'high':
      return sharePrice * 0.4 * 100 + 400;
    case 'mid':
      return sharePrice * 0.5 * 85 + 250;
    default:
      return sharePrice * 0.225 * 75 + 250;
  }
}

/**
 * Splits the merger bonuses among the shareholders (1008:2448):
 * - The largest holders share the full bonus equally.
 * - The second-largest holders share half the bonus equally, also when the first place is tied.
 * - A sole shareholder gets the first bonus only.
 * - If the largest holding is a single share, its holders collect both bonuses. That is a
 *   side effect of how the original searches for the maximum, and is kept.
 */
export function calculateMergerBonuses(
  definition: CompanyDefinition,
  sharePrice: number,
  players: readonly PlayerState[]
): Record<string, number> {
  const held = players.map((p) => p.shares[definition.id] ?? 0);
  const first = Math.max(1, ...held);
  const second = Math.max(1, ...held.filter((n) => n < first));
  const firstCount = held.filter((n) => n === first).length;
  const secondCount = held.filter((n) => n === second).length;
  const bonus = calculateMajorityBonus(definition, sharePrice);

  return Object.fromEntries(
    players.map((p, i) => [
      p.id,
      (held[i] === first ? bonus / firstCount : 0) +
        (held[i] === second ? bonus / 2 / secondCount : 0),
    ])
  );
}

/** Checks that a shareholder accounts for each of their shares exactly once. */
export function validateShareDisposition(
  heldShares: number,
  choices: ShareDispositionChoices
): ShareDispositionValidation {
  const { sell, trade, hold } = choices;
  if (![sell, trade, hold].every((n) => Number.isInteger(n) && n >= 0)) {
    return { valid: false, reason: 'Share counts must be whole numbers of 0 or more' };
  }
  if (sell + trade + hold !== heldShares) {
    return {
      valid: false,
      reason: `Sell (${sell}), trade (${trade}) and hold (${hold}) must add up to the ${heldShares} shares held`,
    };
  }
  return { valid: true };
}

/**
 * Carries out one shareholder's decision in a merger (1008:2448):
 * - Sold shares pay the price from before the merger.
 * - Two traded shares give one share of the survivor; an odd one out is lost.
 * - With Hard Share Limits, trades stop at the share limit and the rest is sold.
 *   Without it, trades may push the total above the limit.
 * - Kept shares stay with the player and still count against the share limit.
 */
export function applyShareDisposition(
  player: PlayerState,
  defunctCompanyId: CompanyId,
  defunctPrice: number,
  survivorCompany: CompanyState,
  choices: ShareDispositionChoices,
  hardShareLimits: boolean = false
): ShareDispositionResult {
  const held = player.shares[defunctCompanyId] ?? 0;
  const validation = validateShareDisposition(held, choices);
  if (!validation.valid) throw new Error(`Invalid share disposition: ${validation.reason}`);

  let sold = choices.sell;
  let sharesReceived = Math.floor(choices.trade / 2);
  if (hardShareLimits && sharesReceived > survivorCompany.availableShares) {
    sharesReceived = survivorCompany.availableShares;
    sold += choices.trade - sharesReceived * 2;
  }
  const cashReceived = sold * defunctPrice;

  return {
    player: {
      ...player,
      cash: player.cash + cashReceived,
      shares: {
        ...player.shares,
        [defunctCompanyId]: choices.hold,
        [survivorCompany.id]: (player.shares[survivorCompany.id] ?? 0) + sharesReceived,
      },
    },
    survivorCompany: {
      ...survivorCompany,
      availableShares: Math.max(0, survivorCompany.availableShares - sharesReceived),
    },
    cashReceived,
    sharesReceived,
  };
}

/** Hands all squares of the defunct company to the survivor. */
export function consolidateMergerTerritory(
  board: readonly (readonly CellState[])[],
  defunctCompanyId: CompanyId,
  survivorCompanyId: CompanyId
): CellState[][] {
  return board.map((row) =>
    row.map((cell) =>
      cell.type === 'company' && cell.companyId === defunctCompanyId
        ? { type: 'company', companyId: survivorCompanyId }
        : cell
    )
  );
}

/** Players who decide about their defunct shares, starting with the active player. */
export function getShareholderQueue(
  defunctCompanyId: CompanyId,
  players: readonly PlayerState[],
  activePlayerIndex: number
): string[] {
  return players
    .map((_, i) => players[(activePlayerIndex + i) % players.length]!)
    .filter((p) => (p.shares[defunctCompanyId] ?? 0) > 0)
    .map((p) => p.id);
}
