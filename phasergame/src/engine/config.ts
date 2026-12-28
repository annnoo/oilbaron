import type {
  CompanyDefinition,
  CompanyId,
  CompanyState,
  GameConfig,
  GameState,
  HandTile,
  PlayerInput,
  PlayerState,
} from './types';
import { createRng } from './random';
import { createDrawPile, createEmptyBoard } from './board';

export { createEmptyBoard } from './board';
export { createRng, shuffle } from './random';
export type { GameConfig };

/** 85/27: the original stores 3.148148 per square for the low tier. */
const LOW_TIER_DELTA = 85 / 27;

/** Dividend growth per square of the high tier, as a constant in the original. */
export const HIGH_TIER_DIVIDEND_DELTA = 2.33333333;

/**
 * The eight companies in the original order 1..8. Prices: 1048:10c1, dividends: 1008:4c3f.
 * The IDs are older than this table: 'royal' is the Colored Cube, 'tower' the Pyramid.
 */
export const CLASSIC_COMPANIES: CompanyDefinition[] = [
  { id: 'imperial', name: 'Imperial Oil and Gas', shortName: 'Imperial', letter: 'I', tier: 'high', basePrice: 40, priceDelta: 2, color: '#2a9d8f', dividendYield: 0.0375 },
  { id: 'royal', name: 'Colored Cube Oil Co.', shortName: 'Cube', letter: 'C', tier: 'high', basePrice: 40, priceDelta: 2, color: '#1d3557', dividendYield: 0.0375 },
  { id: 'american', name: 'American Natural Gas Co.', shortName: 'American', letter: 'A', tier: 'mid', basePrice: 20, priceDelta: 3, color: '#e63946', dividendYield: 0.01 },
  { id: 'arabian', name: 'Oil Arabia, Inc.', shortName: 'Arabian', letter: 'Ar', tier: 'mid', basePrice: 20, priceDelta: 3, color: '#f4a261', dividendYield: 0.01 },
  { id: 'tower', name: 'Pyramid Oil Co.', shortName: 'Pyramid', letter: 'Py', tier: 'mid', basePrice: 20, priceDelta: 3, color: '#457b9d', dividendYield: 0.01 },
  { id: 'supra', name: 'SupraCo Fuel Resources', shortName: 'SupraCo', letter: 'S', tier: 'low', basePrice: 7.5, priceDelta: LOW_TIER_DELTA, color: '#e76f51', dividendYield: 0.01 },
  { id: 'weemoco', name: 'Weem Oil Refining', shortName: 'Weemoco', letter: 'W', tier: 'low', basePrice: 7.5, priceDelta: LOW_TIER_DELTA, color: '#38b000', dividendYield: 0.01 },
  { id: 'purple', name: 'Purple Oil Company, Int.', shortName: 'Purple', letter: 'P', tier: 'low', basePrice: 7.5, priceDelta: LOW_TIER_DELTA, color: '#8b5cf6', dividendYield: 0.01 },
];

/** Defaults as the original's Options dialog shows them on first start. */
export const DEFAULT_CONFIG: GameConfig = {
  ruleset: 'oilbaron_classic',
  founderBonusShares: 10,
  boardRows: 12,
  boardCols: 15,
  handSize: 7,
  safeThreshold: Number.MAX_SAFE_INTEGER,
  maxSharesPerPurchase: 500,
  totalSharesPerCompany: 1500,
  startingCash: 2500,
  companies: CLASSIC_COMPANIES,
  payDividends: true,
  hardShareLimits: false,
  allowBlanks: false,
  purchaseLimit: false,
  showDiscard: false,
  hideChitsOnPlay: false,
  randomSharePrices: false,
  randomDividends: false,
};

export const CLASSIC_CONFIG = DEFAULT_CONFIG;

/** Ranges the original's Options dialog accepts (1070:0002). */
export const OPTION_LIMITS = {
  players: { min: 1, max: 6 },
  handSize: { min: 1, max: 14 },
  boardRows: { min: 12, max: 26 },
  boardCols: { min: 12, max: 26 },
  startingCash: { min: 250, max: 2147483647 },
  totalSharesPerCompany: { min: 500, max: 10000000 },
  maxSharesPerPurchase: { min: 100, max: 10000000 },
} as const;

/** Returns one message per option the original's Options dialog would refuse. */
export function validateGameConfig(config: GameConfig): string[] {
  const errors: string[] = [];
  const check = (key: 'handSize' | 'boardRows' | 'boardCols' | 'startingCash' | 'totalSharesPerCompany' | 'maxSharesPerPurchase', label: string): void => {
    const { min, max } = OPTION_LIMITS[key];
    const value = config[key];
    if (!Number.isInteger(value) || value < min || value > max) {
      errors.push(`${label} must be between ${min} and ${max}`);
    }
  };
  check('handSize', 'Number of Chits');
  check('boardCols', 'Columns');
  check('boardRows', 'Rows');
  check('startingCash', 'Starting Cash');
  check('totalSharesPerCompany', 'Share Limit');
  if (config.purchaseLimit) {
    check('maxSharesPerPurchase', 'Purchase Limit');
    if (config.maxSharesPerPurchase > config.totalSharesPerCompany) {
      errors.push('Purchase Limit must not exceed the Share Limit');
    }
  }
  return errors;
}

export const DEFAULT_PLAYER_COLORS: readonly string[] = [
  '#f59e0b', // Gold / Amber
  '#38bdf8', // Cyan / Sky Blue
  '#22c55e', // Emerald Green
  '#a855f7', // Violet / Purple
  '#f97316', // Coral / Orange
  '#ef4444', // Crimson / Red
];

/** Random Share Costs and Random Dividends, rolled once per game (1048:10c1). */
function rollEconomy(config: GameConfig, rng: () => number): CompanyDefinition[] {
  if (!config.randomSharePrices && !config.randomDividends) return config.companies;
  const random = (n: number): number => Math.floor(rng() * n);
  const rolls = {
    high: { price: [40, 20], dividend: 7000, divisor: 6 },
    mid: { price: [20, 10], dividend: 2000, divisor: 6 },
    low: { price: [9, 5], dividend: 1000, divisor: 5 },
  } as const;

  return config.companies.map((def) => {
    if (def.tier === 'custom') return def;
    const roll = rolls[def.tier];
    const basePrice = config.randomSharePrices
      ? random(roll.price[0]) + roll.price[1]
      : def.basePrice;
    if (!config.randomDividends) return { ...def, basePrice };
    const dividendBase = random(roll.dividend) / 1000 + 0.02;
    return { ...def, basePrice, dividendBase, dividendDelta: dividendBase / basePrice / roll.divisor };
  });
}

/**
 * Sets up a new game: empty board, all hands dealt, first player to place.
 */
export function createInitialGameState(
  config: GameConfig,
  players: readonly PlayerInput[],
  seed?: number
): GameState {
  if (players.length < OPTION_LIMITS.players.min || players.length > OPTION_LIMITS.players.max) {
    throw new Error(`Player count must be 1 to 6, got ${players.length}`);
  }
  const rng = seed !== undefined ? createRng(seed) : Math.random;
  const inputs = players.map((p) => (typeof p === 'string' ? { name: p } : p));

  const effectiveConfig: GameConfig = {
    ...config,
    companies: rollEconomy(config, rng),
    // "Cannot have blanks with computer players" (1008:687f)
    allowBlanks: Boolean(config.allowBlanks) && !inputs.some((p) => p.isAi),
  };

  const { pool, reserve } = createDrawPile(
    effectiveConfig.boardRows,
    effectiveConfig.boardCols,
    Boolean(effectiveConfig.allowBlanks),
    rng
  );

  const noShares = (): Record<CompanyId, number> =>
    Object.fromEntries(effectiveConfig.companies.map((c) => [c.id, 0]));

  const playerStates: PlayerState[] = inputs.map((input, i) => ({
    id: input.id ?? `p${i + 1}`,
    name: input.name,
    isAi: input.isAi ?? false,
    cash: effectiveConfig.startingCash,
    shares: noShares(),
    hand: pool
      .splice(0, effectiveConfig.handSize)
      .map((tile, slot): HandTile => ({ ...tile, slot, age: 1, blocked: false })),
    color: input.color ?? DEFAULT_PLAYER_COLORS[i % DEFAULT_PLAYER_COLORS.length],
    aiDifficulty: input.isAi ? (input.aiDifficulty ?? 'smart') : undefined,
  }));

  const companyStates: Record<CompanyId, CompanyState> = {};
  for (const def of effectiveConfig.companies) {
    companyStates[def.id] = {
      id: def.id,
      name: def.name,
      tier: def.tier,
      color: def.color,
      size: 0,
      isActive: false,
      isSafe: false,
      availableShares: effectiveConfig.totalSharesPerCompany,
    };
  }

  return {
    config: effectiveConfig,
    board: createEmptyBoard(effectiveConfig.boardRows, effectiveConfig.boardCols),
    tilePool: pool,
    tileReserve: reserve,
    companies: companyStates,
    players: playerStates,
    activePlayerIndex: 0,
    phase: 'place_tile',
    pendingFounding: null,
    pendingMerger: null,
    turnPurchasedSharesCount: 0,
    turnPurchasedShares: {},
    turnSoldShares: {},
    turnNumber: 0,
    emptyPoolTurns: 0,
    mergerReports: [],
    finalStandings: null,
    lastDividendPayout: null,
    history: [],
    winnerPlayerId: null,
  };
}
