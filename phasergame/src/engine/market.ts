import { HIGH_TIER_DIVIDEND_DELTA } from './config';
import type {
  CompanyDefinition,
  CompanyId,
  CompanyState,
  GameState,
  PlayerState,
  SharePurchase,
  ShareSale,
} from './types';

export type CompanyDefinitionsInput =
  | Record<CompanyId, CompanyDefinition>
  | Partial<Record<CompanyId, CompanyDefinition>>
  | readonly CompanyDefinition[];

export interface SharePurchaseValidation {
  valid: boolean;
  reason?: string;
  totalCost: number;
  aggregatedCounts: Map<CompanyId, number>;
}

export interface BuySharesResult {
  success: boolean;
  error?: string;
  player: PlayerState;
  companies: Record<CompanyId, CompanyState>;
  totalCost: number;
}

export interface ShareSaleValidation {
  valid: boolean;
  reason?: string;
  totalRevenue: number;
  aggregatedCounts: Map<CompanyId, number>;
}

export interface SellSharesResult {
  success: boolean;
  error?: string;
  player: PlayerState;
  companies: Record<CompanyId, CompanyState>;
  totalRevenue: number;
  soldCounts: Record<CompanyId, number>;
}

export interface PlayerDividendsResult {
  totalDividend: number;
  breakdown: Record<CompanyId, number>;
}

/**
 * Resolves a company definition from either an array or a record mapping.
 */
export function getCompanyDefinition(
  definitions: CompanyDefinitionsInput,
  companyId: CompanyId
): CompanyDefinition | undefined {
  if (Array.isArray(definitions)) {
    return definitions.find((d) => d.id === companyId);
  }
  return (definitions as Record<CompanyId, CompanyDefinition>)[companyId];
}

/** Squares beyond this count no longer raise price or dividend (1008:4c3f). */
export const MAX_PRICED_SIZE = 45;

/**
 * Share price of a company (1008:4c3f): base price at two squares plus a fixed amount per
 * further square, up to 45 squares. Inactive companies are worth 0.
 */
export function calculateSharePrice(definition: CompanyDefinition, size: number): number {
  if (size < 2) return 0;
  return definition.basePrice + (Math.min(size, MAX_PRICED_SIZE) - 2) * definition.priceDelta;
}

/**
 * Calculates a player's total net worth:
 * Total cash + current market value of all held company stocks.
 */
export function calculateNetWorth(
  player: PlayerState,
  companyStates: Record<CompanyId, CompanyState> | Partial<Record<CompanyId, CompanyState>>,
  definitions: CompanyDefinitionsInput
): number {
  let netWorth = player.cash;

  for (const [companyId, shareCount] of Object.entries(player.shares)) {
    if (shareCount > 0) {
      const company = companyStates[companyId];
      if (company && company.isActive && company.size >= 2) {
        const def = getCompanyDefinition(definitions, companyId);
        if (def) {
          const price = calculateSharePrice(def, company.size);
          netWorth += shareCount * price;
        }
      }
    }
  }

  return netWorth;
}

/** Per-company purchase allowance: one number for all, or one per company. */
export type PurchaseAllowance = number | Partial<Record<CompanyId, number>>;

function allowanceFor(allowance: PurchaseAllowance, companyId: CompanyId): number {
  return typeof allowance === 'number' ? allowance : (allowance[companyId] ?? Infinity);
}

/**
 * Validates share purchases against cash, share limit and, with the Purchase Limit option,
 * what may still be bought of each company this turn (1008:422f).
 */
export function validateSharePurchases(
  player: PlayerState,
  companyStates: Record<CompanyId, CompanyState> | Partial<Record<CompanyId, CompanyState>>,
  definitions: CompanyDefinitionsInput,
  purchases: readonly SharePurchase[],
  allowance: PurchaseAllowance = Infinity
): SharePurchaseValidation {
  const aggregatedCounts = new Map<CompanyId, number>();

  for (const p of purchases) {
    if (p.count < 0 || !Number.isInteger(p.count)) {
      return {
        valid: false,
        reason: `Invalid share count requested for company ${p.companyId}: ${p.count}`,
        totalCost: 0,
        aggregatedCounts,
      };
    }
    if (p.count === 0) continue;
    aggregatedCounts.set(
      p.companyId,
      (aggregatedCounts.get(p.companyId) ?? 0) + p.count
    );
  }

  let totalCost = 0;

  for (const [companyId, count] of aggregatedCounts.entries()) {
    const company = companyStates[companyId];
    if (!company || !company.isActive || company.size < 2) {
      return {
        valid: false,
        reason: `Company ${companyId} is not active on the board`,
        totalCost: 0,
        aggregatedCounts,
      };
    }

    const def = getCompanyDefinition(definitions, companyId);
    if (!def) {
      return {
        valid: false,
        reason: `Company definition not found for ${companyId}`,
        totalCost: 0,
        aggregatedCounts,
      };
    }

    if (company.availableShares < count) {
      return {
        valid: false,
        reason: `Insufficient shares available in bank for ${companyId} (requested ${count}, available ${company.availableShares})`,
        totalCost: 0,
        aggregatedCounts,
      };
    }

    if (count > allowanceFor(allowance, companyId)) {
      return {
        valid: false,
        reason: `Purchase limit for ${companyId} allows only ${allowanceFor(allowance, companyId)} more shares this turn (requested ${count})`,
        totalCost: 0,
        aggregatedCounts,
      };
    }

    totalCost += count * calculateSharePrice(def, company.size);
  }

  if (player.cash < totalCost) {
    return {
      valid: false,
      reason: `Insufficient player cash (required $${totalCost}, player has $${player.cash})`,
      totalCost,
      aggregatedCounts,
    };
  }

  return {
    valid: true,
    totalCost,
    aggregatedCounts,
  };
}

/**
 * Evaluates whether a player can legally execute the requested share purchases.
 */
export function canBuyShares(
  player: PlayerState,
  companyStates: Record<CompanyId, CompanyState> | Partial<Record<CompanyId, CompanyState>>,
  definitions: CompanyDefinitionsInput,
  purchases: readonly SharePurchase[],
  allowance: PurchaseAllowance = Infinity
): boolean {
  return validateSharePurchases(
    player,
    companyStates,
    definitions,
    purchases,
    allowance
  ).valid;
}

/**
 * Immutably executes a share purchase transaction for a player:
 * - Deducts total cost from player cash
 * - Adds shares to player portfolio
 * - Decrements available bank shares for each purchased company
 */
export function buyShares(
  player: PlayerState,
  companyStates: Record<CompanyId, CompanyState> | Partial<Record<CompanyId, CompanyState>>,
  definitions: CompanyDefinitionsInput,
  purchases: readonly SharePurchase[],
  allowance: PurchaseAllowance = Infinity
): BuySharesResult {
  const validation = validateSharePurchases(
    player,
    companyStates,
    definitions,
    purchases,
    allowance
  );

  if (!validation.valid) {
    return {
      success: false,
      error: validation.reason,
      player,
      companies: { ...(companyStates as Record<CompanyId, CompanyState>) },
      totalCost: 0,
    };
  }

  const { totalCost, aggregatedCounts } = validation;

  const newShares: Record<CompanyId, number> = { ...player.shares };
  const newCompanies: Record<CompanyId, CompanyState> = {
    ...(companyStates as Record<CompanyId, CompanyState>),
  };

  for (const [companyId, count] of aggregatedCounts.entries()) {
    newShares[companyId] = (newShares[companyId] ?? 0) + count;
    const company = companyStates[companyId]!;
    newCompanies[companyId] = {
      ...company,
      availableShares: company.availableShares - count,
    };
  }

  const newPlayer: PlayerState = {
    ...player,
    cash: player.cash - totalCost,
    shares: newShares,
    hand: [...player.hand],
  };

  return {
    success: true,
    player: newPlayer,
    companies: newCompanies,
    totalCost,
  };
}

/**
 * Validates whether a player can legally execute the requested share sales.
 */
export function validateShareSales(
  player: PlayerState,
  companyStates: Record<CompanyId, CompanyState> | Partial<Record<CompanyId, CompanyState>>,
  definitions: CompanyDefinitionsInput,
  sales: readonly ShareSale[]
): ShareSaleValidation {
  const aggregatedCounts = new Map<CompanyId, number>();

  for (const s of sales) {
    if (!Number.isInteger(s.count) || s.count < 0) {
      return {
        valid: false,
        reason: 'Share sale count must be a non-negative whole number',
        totalRevenue: 0,
        aggregatedCounts: new Map(),
      };
    }
    if (s.count === 0) continue;
    aggregatedCounts.set(s.companyId, (aggregatedCounts.get(s.companyId) ?? 0) + s.count);
  }

  let totalRevenue = 0;

  for (const [companyId, requestedCount] of aggregatedCounts.entries()) {
    const company = companyStates[companyId];
    const def = getCompanyDefinition(definitions, companyId);

    if (!company || !def || !company.isActive || company.size < 2) {
      return {
        valid: false,
        reason: `Company ${def?.name ?? companyId} is not currently active on the board`,
        totalRevenue: 0,
        aggregatedCounts,
      };
    }

    const ownedShares = player.shares[companyId] ?? 0;
    if (requestedCount > ownedShares) {
      return {
        valid: false,
        reason: `Requested sale of ${requestedCount} shares in ${def.name} exceeds owned shares (${ownedShares})`,
        totalRevenue: 0,
        aggregatedCounts,
      };
    }

    const price = calculateSharePrice(def, company.size);
    totalRevenue += requestedCount * price;
  }

  return {
    valid: true,
    totalRevenue,
    aggregatedCounts,
  };
}

/**
 * Immutably executes a share sale transaction:
 * - Deducts shares from player portfolio
 * - Adds proceeds to player cash
 * - Returns sold shares to company bank inventory
 */
export function sellShares(
  player: PlayerState,
  companyStates: Record<CompanyId, CompanyState> | Partial<Record<CompanyId, CompanyState>>,
  definitions: CompanyDefinitionsInput,
  sales: readonly ShareSale[]
): SellSharesResult {
  const validation = validateShareSales(player, companyStates, definitions, sales);

  if (!validation.valid) {
    return {
      success: false,
      error: validation.reason,
      player,
      companies: { ...(companyStates as Record<CompanyId, CompanyState>) },
      totalRevenue: 0,
      soldCounts: {},
    };
  }

  const { totalRevenue, aggregatedCounts } = validation;
  const newShares: Record<CompanyId, number> = { ...player.shares };
  const newCompanies: Record<CompanyId, CompanyState> = {
    ...(companyStates as Record<CompanyId, CompanyState>),
  };
  const soldCounts: Record<CompanyId, number> = {};

  for (const [companyId, count] of aggregatedCounts.entries()) {
    newShares[companyId] = (newShares[companyId] ?? 0) - count;
    soldCounts[companyId] = count;
    const company = companyStates[companyId]!;
    newCompanies[companyId] = {
      ...company,
      availableShares: company.availableShares + count,
    };
  }

  const newPlayer: PlayerState = {
    ...player,
    cash: player.cash + totalRevenue,
    shares: newShares,
    hand: [...player.hand],
  };

  return {
    success: true,
    player: newPlayer,
    companies: newCompanies,
    totalRevenue,
    soldCounts,
  };
}

/**
 * Sells all shares held by a player in all currently active companies.
 */
export function sellAllShares(
  player: PlayerState,
  companyStates: Record<CompanyId, CompanyState> | Partial<Record<CompanyId, CompanyState>>,
  definitions: CompanyDefinitionsInput
): SellSharesResult {
  const sales: ShareSale[] = [];

  for (const [companyId, count] of Object.entries(player.shares)) {
    if (count > 0) {
      const company = companyStates[companyId];
      if (company && company.isActive && company.size >= 2) {
        sales.push({ companyId, count });
      }
    }
  }

  return sellShares(player, companyStates, definitions, sales);
}

/**
 * Dividend per share and turn (1008:4c3f). Not rounded: the original keeps fractions of a
 * cent and only rounds for display.
 */
export function calculateCompanyDividend(definition: CompanyDefinition, size: number): number {
  if (size < 2) return 0;
  const squares = Math.min(size, MAX_PRICED_SIZE);
  if (definition.dividendBase !== undefined) {
    return definition.dividendBase + (squares - 3) * (definition.dividendDelta ?? 0);
  }
  if (definition.tier === 'high') {
    return (definition.basePrice + (squares - 2) * HIGH_TIER_DIVIDEND_DELTA) * (definition.dividendYield ?? 0.0375);
  }
  return calculateSharePrice(definition, size) * (definition.dividendYield ?? 0.01);
}

/**
 * Calculates total dividend earnings for a player across all active holdings.
 */
export function calculatePlayerDividends(
  player: PlayerState,
  companyStates: Record<CompanyId, CompanyState> | Partial<Record<CompanyId, CompanyState>>,
  definitions: CompanyDefinitionsInput
): PlayerDividendsResult {
  let totalDividend = 0;
  const breakdown: Record<CompanyId, number> = {};

  for (const [companyId, count] of Object.entries(player.shares)) {
    if (count > 0) {
      const company = companyStates[companyId];
      if (company && company.isActive && company.size >= 2) {
        const def = getCompanyDefinition(definitions, companyId);
        if (def) {
          const divPerShare = calculateCompanyDividend(def, company.size);
          const compTotal = count * divPerShare;
          if (compTotal > 0) {
            breakdown[companyId] = compTotal;
            totalDividend += compTotal;
          }
        }
      }
    }
  }

  return { totalDividend, breakdown };
}

/** Shares of a company held by all players together, including kept shares. */
export function countHeldShares(players: readonly PlayerState[], companyId: CompanyId): number {
  return players.reduce((sum, p) => sum + (p.shares[companyId] ?? 0), 0);
}

/**
 * What the active player may still buy of a company this turn under the Purchase Limit
 * option; Infinity when it is off. Selling gives allowance back (1008:422f).
 */
export function getPurchaseAllowance(state: GameState, companyId: CompanyId): number {
  if (!state.config.purchaseLimit) return Infinity;
  return Math.max(
    0,
    state.config.maxSharesPerPurchase -
      (state.turnPurchasedShares?.[companyId] ?? 0) +
      (state.turnSoldShares[companyId] ?? 0)
  );
}

/** The most shares the active player can buy of one company right now (1008:422f). */
export function getMaxPurchase(state: GameState, companyId: CompanyId): number {
  const company = state.companies[companyId];
  const definition = getCompanyDefinition(state.config.companies, companyId);
  if (!company?.isActive || !definition) return 0;
  const price = calculateSharePrice(definition, company.size);
  const player = state.players[state.activePlayerIndex]!;
  return Math.max(
    0,
    Math.min(Math.trunc(player.cash / price), company.availableShares, getPurchaseAllowance(state, companyId))
  );
}
