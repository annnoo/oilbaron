export type CompanyId =
  | 'american'
  | 'arabian'
  | 'imperial'
  | 'supra'
  | 'tower'
  | 'royal'
  | 'weemoco'
  | 'purple'
  | string;

export type CompanyTier = 'low' | 'mid' | 'high' | 'custom';

export interface CompanyDefinition {
  id: CompanyId;
  name: string;
  tier: CompanyTier;
  basePrice: number;     // Share price at two squares: $40 (high), $20 (mid), $7.50 (low)
  priceDelta: number;    // Added per further square: $2 (high), $3 (mid), $3.148148 (low)
  color: string;
  letter?: string;
  icon?: string;
  shortName?: string;
  isDormant?: boolean;
  dividendYield?: number; // 0.0375 (high), 0.01 (mid and low)
  dividendBase?: number;  // Only with Random Dividends: dividend per share at three squares
  dividendDelta?: number; // Only with Random Dividends: added per further square
}

export interface CompanyState {
  id: CompanyId;
  name: string;
  tier: CompanyTier;
  color: string;
  size: number;          // Number of connected tiles on the board
  isActive: boolean;     // True if currently founded on the board
  isSafe: boolean;       // Always false: the original has no safe companies. Kept for the UI.
  availableShares: number; // Share limit minus all shares held by players, never below 0
}

export interface TileCoord {
  row: number; // 0..rows-1
  col: number; // 0..cols-1
  isBlank?: boolean;
}

/** A chit in a player's hand. `slot` is its fixed place in the rack. */
export interface HandTile extends TileCoord {
  slot?: number;
  age?: number;      // Turns the owner has started with this chit (used by computer players)
  blocked?: boolean; // Cannot be placed this turn: would found a ninth company
}

export type CellState =
  | { type: 'empty' }
  | { type: 'unincorporated' }
  | { type: 'company'; companyId: CompanyId }
  | { type: 'discarded' };

export interface PlayerState {
  id: string;
  name: string;
  isAi: boolean;
  cash: number;
  shares: Record<CompanyId, number>;
  hand: HandTile[];
  color?: string;
  aiDifficulty?: 'dumb' | 'smart';
}

export interface PlayerInit {
  id?: string;
  name: string;
  isAi?: boolean;
  color?: string;
  aiDifficulty?: 'dumb' | 'smart';
}

export type PlayerInput = string | PlayerInit;

export type TurnPhase =
  | 'place_tile'
  | 'choose_founding_company'
  | 'choose_merger_survivor'
  | 'dispose_merger_shares'
  | 'buy_shares'
  | 'game_over';

export interface PendingFoundingState {
  coord: TileCoord;
  connectedCoords: TileCoord[];
  availableCompanyIds: CompanyId[];
}

export interface PendingMergerState {
  coord: TileCoord;
  participatingCompanyIds: CompanyId[];
  survivingCompanyId: CompanyId | null;
  defunctCompanyQueue: CompanyId[];
  currentDefunctCompanyId: CompanyId | null;
  shareholderQueue: string[]; // Player IDs with shares in currentDefunctCompanyId
  currentShareholderIndex: number;
  preMergerPrices: Record<CompanyId, number>;
  bonuses?: Record<string, number>; // Bonus paid per player ID for currentDefunctCompanyId
}

/** What the original shows in its "Merger Statistics" dialog. */
export interface MergerReport {
  defunctCompanyId: CompanyId;
  survivingCompanyId: CompanyId;
  defunctPrice: number;
  survivorPrice: number;
  players: { playerId: string; shares: number; bonus: number }[];
}

export interface FinalStanding {
  playerId: string;
  rank: number; // Players with equal wealth share a rank
  wealth: number;
}

export interface SharePurchase {
  companyId: CompanyId;
  count: number;
}

export interface ShareSale {
  companyId: CompanyId;
  count: number;
}

export interface DividendPayout {
  playerId: string;
  totalDividend: number;
  breakdown: Record<CompanyId, number>;
}

export interface ShareDispositionChoices {
  sell: number;
  trade: number;
  hold: number;
}

export type GameAction =
  | { type: 'PLACE_TILE'; coord: TileCoord }
  | { type: 'PLACE_BLANK_TILE'; blankTileCoord: TileCoord; targetCoord: TileCoord }
  | { type: 'CHOOSE_FOUNDED_COMPANY'; companyId: CompanyId }
  | { type: 'CHOOSE_MERGER_SURVIVOR'; survivorCompanyId: CompanyId }
  | { type: 'DISPOSE_MERGER_SHARES'; choices: ShareDispositionChoices }
  | { type: 'BUY_SHARES'; purchases: SharePurchase[] }
  | { type: 'SELL_SHARES'; sales: ShareSale[] }
  | { type: 'SELL_ALL_SHARES' }
  | { type: 'DISCARD_DEAD_TILE'; coord: TileCoord } // Any chit; takes the place of placing one
  | { type: 'SET_PLAYER_CONTROL'; playerId: string; control: 'human' | 'computer' }
  | { type: 'END_TURN' };

export interface GameConfig {
  ruleset: 'oilbaron_classic';
  founderBonusShares: number;    // 10
  boardRows: number;             // Original "Rows", 12..26, default 12
  boardCols: number;             // Original "Columns", 12..26, default 15
  handSize: number;              // Original "Number of Chits", 1..14, default 7
  safeThreshold: number;         // Unused: the original has no safe companies
  maxSharesPerPurchase: number;  // Original "Purchase Limit": per company and turn, default 500
  totalSharesPerCompany: number; // Original "Share Limit", default 1500
  startingCash: number;          // Default $2,500
  companies: CompanyDefinition[];// In the original order 1..8; the order matters for ties
  payDividends?: boolean;        // Paid at the start of a player's turn. Default on
  hardShareLimits?: boolean;     // Merger trades may not exceed the share limit. Default off
  allowBlanks?: boolean;         // Blank pieces; off as soon as a computer plays. Default off
  purchaseLimit?: boolean;       // Apply maxSharesPerPurchase. Default off
  showDiscard?: boolean;         // Display only: mark discarded squares. Default off
  hideChitsOnPlay?: boolean;     // Display only: hide the chits after placing. Default off
  randomSharePrices?: boolean;   // Original "Random Share Costs". Default off
  randomDividends?: boolean;     // Default off
}

export interface GameState {
  config: GameConfig;
  board: CellState[][];
  tilePool: TileCoord[]; // Chits still to be drawn, next one first
  tileReserve?: TileCoord[]; // Squares left over because blanks were drawn in their place
  companies: Record<CompanyId, CompanyState>;
  players: PlayerState[];
  activePlayerIndex: number;
  phase: TurnPhase;
  pendingFounding: PendingFoundingState | null;
  pendingMerger: PendingMergerState | null;
  turnPurchasedSharesCount: number;
  turnSoldShares: Record<CompanyId, number>;
  turnPurchasedShares?: Record<CompanyId, number>;
  turnNumber?: number;     // Turns finished since the start of the game
  emptyPoolTurns?: number; // Turns started since the last chit was drawn
  mergerReports?: MergerReport[]; // Mergers of the current turn, oldest first
  finalStandings?: FinalStanding[] | null;
  lastDividendPayout?: DividendPayout | null;
  history: GameAction[];
  winnerPlayerId: string | null;
}
