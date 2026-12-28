import { applyTilePlacement, classifyMove, coordEquals, isTileDead } from './board';
import {
  buyShares,
  calculateNetWorth,
  calculatePlayerDividends,
  calculateSharePrice,
  countHeldShares,
  getPurchaseAllowance,
  sellAllShares,
  sellShares,
} from './market';
import type { SellSharesResult } from './market';
import {
  applyShareDisposition,
  calculateMergerBonuses,
  consolidateMergerTerritory,
  findJoinedCompany,
  findNextMerger,
  getShareholderQueue,
} from './merger';
import type {
  CellState,
  CompanyId,
  CompanyState,
  FinalStanding,
  GameAction,
  GameState,
  HandTile,
  PlayerState,
  TileCoord,
} from './types';

/** Current share price of every company; 0 for inactive ones. */
export function getSharePrices(state: GameState): Record<CompanyId, number> {
  return Object.fromEntries(
    state.config.companies.map((def) => [
      def.id,
      calculateSharePrice(def, state.companies[def.id]?.size ?? 0),
    ])
  );
}

/** Recounts every company from the board, which also sets the new prices (1008:4c3f). */
function recount(state: GameState): GameState {
  const sizes = new Map<CompanyId, number>();
  for (const row of state.board) {
    for (const cell of row) {
      if (cell.type === 'company') sizes.set(cell.companyId, (sizes.get(cell.companyId) ?? 0) + 1);
    }
  }
  const companies: Record<CompanyId, CompanyState> = {};
  for (const [id, company] of Object.entries(state.companies)) {
    const size = sizes.get(id) ?? 0;
    companies[id] = {
      ...company,
      size,
      isActive: size > 0,
      isSafe: false,
      availableShares: Math.max(
        0,
        state.config.totalSharesPerCompany - countHeldShares(state.players, id)
      ),
    };
  }
  return { ...state, companies };
}

function inBounds(state: GameState, { row, col }: TileCoord): boolean {
  return row >= 0 && row < state.config.boardRows && col >= 0 && col < state.config.boardCols;
}

function requirePhase(state: GameState, phase: GameState['phase'], what: string): void {
  if (state.phase !== phase) throw new Error(`Cannot ${what} during phase '${state.phase}'`);
}

function withActivePlayer(state: GameState, change: Partial<PlayerState>): PlayerState[] {
  return state.players.map((p, i) => (i === state.activePlayerIndex ? { ...p, ...change } : p));
}

function activePlayer(state: GameState): PlayerState {
  return state.players[state.activePlayerIndex]!;
}

/** Whether the player holds a chit that may be placed this turn. */
export function hasPlayableTile(
  player: PlayerState,
  board: readonly (readonly CellState[])[],
  companies: Record<CompanyId, CompanyState>
): boolean {
  return player.hand.some((tile) => tile.isBlank || !isTileDead(board, tile, companies));
}

// ---------------------------------------------------------------------------
// Placing, founding, merging
// ---------------------------------------------------------------------------

function resolvePlacement(state: GameState, coord: TileCoord): GameState {
  const move = classifyMove(state.board, coord, state.companies);

  if (move.type === 'isolated') {
    const board = applyTilePlacement(state.board, coord, { type: 'unincorporated' });
    return { ...state, board, phase: 'buy_shares' };
  }

  if (move.type === 'founding') {
    return {
      ...state,
      board: applyTilePlacement(state.board, coord, { type: 'unincorporated' }),
      phase: 'choose_founding_company',
      pendingFounding: {
        coord,
        connectedCoords: move.connectedCoords,
        availableCompanyIds: state.config.companies
          .filter((def) => !state.companies[def.id]?.isActive)
          .map((def) => def.id),
      },
    };
  }

  // Expansion or merger: the square and the single squares next to it join one company.
  // Prices stay as they were before the placement until all mergers of this step are done.
  const companyId = findJoinedCompany(state.board, coord, getSharePrices(state))!;
  const cell: CellState = { type: 'company', companyId };
  let board = applyTilePlacement(state.board, coord, cell);
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
    const next = { row: coord.row + dr, col: coord.col + dc };
    if (board[next.row]?.[next.col]?.type === 'unincorporated') {
      board = applyTilePlacement(board, next, cell);
    }
  }
  return continueMergers({ ...state, board }, coord);
}

/**
 * Merges the companies around `coord` two at a time (1008:2448). Stops when a shareholder
 * has to decide; otherwise goes on until one company is left there.
 */
function continueMergers(state: GameState, coord: TileCoord): GameState {
  for (;;) {
    const prices = getSharePrices(state);
    const pair = findNextMerger(state.board, coord, prices);
    if (!pair) {
      return { ...recount(state), pendingMerger: null, phase: 'buy_shares' };
    }

    const { survivorId, defunctId } = pair;
    const defunct = state.config.companies.find((def) => def.id === defunctId)!;
    const bonuses = calculateMergerBonuses(defunct, prices[defunctId]!, state.players);
    const queue = getShareholderQueue(defunctId, state.players, state.activePlayerIndex);

    state = {
      ...state,
      board: consolidateMergerTerritory(state.board, defunctId, survivorId),
      players: state.players.map((p) => ({ ...p, cash: p.cash + bonuses[p.id]! })),
      mergerReports: [
        ...(state.mergerReports ?? []),
        {
          defunctCompanyId: defunctId,
          survivingCompanyId: survivorId,
          defunctPrice: prices[defunctId]!,
          survivorPrice: prices[survivorId]!,
          players: state.players.map((p) => ({
            playerId: p.id,
            shares: p.shares[defunctId] ?? 0,
            bonus: bonuses[p.id]!,
          })),
        },
      ],
    };

    if (queue.length > 0) {
      return {
        ...state,
        phase: 'dispose_merger_shares',
        pendingMerger: {
          coord,
          participatingCompanyIds: [survivorId, defunctId],
          survivingCompanyId: survivorId,
          defunctCompanyQueue: [],
          currentDefunctCompanyId: defunctId,
          shareholderQueue: queue,
          currentShareholderIndex: 0,
          preMergerPrices: { [survivorId]: prices[survivorId]!, [defunctId]: prices[defunctId]! },
          bonuses,
        },
      };
    }
    state = recount(state);
  }
}

// ---------------------------------------------------------------------------
// Hands and turn change
// ---------------------------------------------------------------------------

/**
 * Deals chits into the free places of a hand (1008:21eb). With `turnStart` it also ages
 * all chits by one turn and marks those that cannot be placed this turn (1008:38c8).
 */
function refillHand(
  state: GameState,
  playerIndex: number,
  turnStart: boolean
): GameState {
  const player = state.players[playerIndex]!;
  const tilePool = [...state.tilePool];
  const bySlot = new Map<number, HandTile>();
  const unplaced: HandTile[] = [];
  for (const tile of player.hand) {
    if (tile.slot !== undefined && !bySlot.has(tile.slot)) bySlot.set(tile.slot, tile);
    else unplaced.push(tile);
  }

  const hand: HandTile[] = [];
  for (let slot = 0; slot < Math.max(state.config.handSize, player.hand.length); slot++) {
    let tile = bySlot.get(slot) ?? unplaced.shift();
    if (!tile && slot < state.config.handSize && tilePool.length > 0) {
      tile = { ...tilePool.shift()!, age: 0 };
    }
    if (!tile) continue;
    hand.push({
      ...tile,
      slot,
      age: (tile.age ?? 0) + (turnStart ? 1 : 0),
      blocked: turnStart ? isTileDead(state.board, { ...tile, blocked: false }, state.companies) : tile.blocked,
    });
  }
  return {
    ...state,
    tilePool,
    players: state.players.map((p, i) => (i === playerIndex ? { ...p, hand } : p)),
  };
}

/** Whether some free square can still become part of a new company (1008:7591). */
function canStillFound(board: readonly (readonly CellState[])[]): boolean {
  const near = (row: number, col: number): (CellState | undefined)[] => [
    board[row - 1]?.[col],
    board[row + 1]?.[col],
    board[row]?.[col - 1],
    board[row]?.[col + 1],
  ];
  const free = (row: number, col: number): boolean =>
    board[row]?.[col]?.type === 'empty' && !near(row, col).some((c) => c?.type === 'company');

  return board.some((cells, row) =>
    cells.some(
      (_, col) =>
        free(row, col) &&
        (near(row, col).some((c) => c?.type === 'unincorporated') ||
          free(row - 1, col) ||
          free(row + 1, col) ||
          free(row, col - 1) ||
          free(row, col + 1))
    )
  );
}

/**
 * The two ways a game ends (1008:38c8, 1008:7591), checked when a turn begins:
 * 1. Exactly one company is active, more than a quarter as many turns as squares were
 *    played, and no further company can be founded.
 * 2. Since the last chit was drawn, half as many turns were started as all hands hold chits.
 */
export function isGameOver(state: GameState): boolean {
  const { boardRows, boardCols, handSize } = state.config;
  const active = Object.values(state.companies).filter((c) => c.isActive).length;
  if (
    active === 1 &&
    (state.turnNumber ?? 0) > Math.floor((boardRows * boardCols) / 4) &&
    !canStillFound(state.board)
  ) {
    return true;
  }
  const limit = Math.max(1, Math.floor(state.players.length * handSize * 0.5));
  return (state.emptyPoolTurns ?? 0) >= limit;
}

/**
 * Final ranking by cash plus shares at current prices (1008:35ac). There are no final
 * bonuses and nothing is sold; players with equal wealth share a rank.
 */
export function getFinalStandings(state: GameState): FinalStanding[] {
  const wealth = state.players.map((p) =>
    calculateNetWorth(p, state.companies, state.config.companies)
  );
  return state.players.map((p, i) => ({
    playerId: p.id,
    wealth: wealth[i]!,
    rank: 1 + wealth.filter((w) => w > wealth[i]!).length,
  }));
}

/** Passes the turn on (1008:38c8). */
function startNextTurn(state: GameState): GameState {
  const index = (state.activePlayerIndex + 1) % state.players.length;
  const next: GameState = {
    ...state,
    activePlayerIndex: index,
    phase: 'place_tile',
    turnPurchasedSharesCount: 0,
    turnPurchasedShares: {},
    turnSoldShares: {},
    mergerReports: [],
    lastDividendPayout: null,
    players: state.players.map((p, i) =>
      i === state.activePlayerIndex
        ? { ...p, hand: p.hand.map((t) => ({ ...t, blocked: false })) }
        : p
    ),
  };

  if (state.config.payDividends) {
    const player = next.players[index]!;
    const payout = calculatePlayerDividends(player, next.companies, next.config.companies);
    next.lastDividendPayout = { playerId: player.id, ...payout };
    next.players = next.players.map((p, i) =>
      i === index ? { ...p, cash: p.cash + payout.totalDividend } : p
    );
  }

  const dealt = refillHand(next, index, true);
  if (dealt.tilePool.length === 0) dealt.emptyPoolTurns = (dealt.emptyPoolTurns ?? 0) + 1;

  if (isGameOver(dealt)) {
    const finalStandings = getFinalStandings(dealt);
    return {
      ...dealt,
      phase: 'game_over',
      finalStandings,
      winnerPlayerId: finalStandings.find((s) => s.rank === 1)!.playerId,
    };
  }
  return { ...dealt, turnNumber: (dealt.turnNumber ?? 0) + 1 };
}

/**
 * A blank covers a square whose chit may still be in the pool or in someone's hand
 * (1008:57a7). A chit still in the pool is swapped for a left-over square. Another player
 * holding it draws a new one at once; the active player at the start of their next turn.
 */
function retireSquare(state: GameState, coord: TileCoord): GameState {
  const reserve = state.tileReserve ?? [];
  const inPool = state.tilePool.findIndex((t) => coordEquals(t, coord));
  if (inPool >= 0) {
    const [replacement, ...tileReserve] = reserve;
    const tilePool = replacement
      ? state.tilePool.map((t, i) => (i === inPool ? replacement : t))
      : state.tilePool.filter((_, i) => i !== inPool);
    return { ...state, tilePool, tileReserve };
  }

  const holder = state.players.findIndex((p) => p.hand.some((t) => coordEquals(t, coord)));
  if (holder >= 0) {
    const players = state.players.map((p, i) =>
      i === holder ? { ...p, hand: p.hand.filter((t) => !coordEquals(t, coord)) } : p
    );
    const without = { ...state, players };
    return holder === state.activePlayerIndex ? without : refillHand(without, holder, false);
  }
  return { ...state, tileReserve: reserve.filter((t) => !coordEquals(t, coord)) };
}

function afterSale(state: GameState, result: SellSharesResult): GameState {
  if (!result.success) throw new Error(result.error);
  const turnSoldShares = { ...state.turnSoldShares };
  for (const [id, count] of Object.entries(result.soldCounts)) {
    turnSoldShares[id] = (turnSoldShares[id] ?? 0) + count;
  }
  return recount({ ...state, players: withActivePlayer(state, result.player), turnSoldShares });
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function applyAction(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'PLACE_TILE': {
      requirePhase(state, 'place_tile', 'place tile');
      const { row, col } = action.coord;
      if (!inBounds(state, action.coord)) {
        throw new Error(`Coordinate (${row}, ${col}) out of bounds`);
      }
      const { hand } = activePlayer(state);
      const tile = hand.find((t) => !t.isBlank && t.row === row && t.col === col);
      if (!tile) throw new Error(`Tile (${row}, ${col}) is not in active player's hand`);
      if (state.board[row]![col]!.type !== 'empty') {
        throw new Error(`Cell (${row}, ${col}) is already occupied`);
      }
      if (isTileDead(state.board, tile, state.companies)) {
        throw new Error('Tile cannot be placed this turn: all companies are already active');
      }
      const players = withActivePlayer(state, { hand: hand.filter((t) => t !== tile) });
      return resolvePlacement({ ...state, players }, { row, col });
    }

    case 'PLACE_BLANK_TILE': {
      requirePhase(state, 'place_tile', 'place blank tile');
      const target = { row: action.targetCoord.row, col: action.targetCoord.col };
      if (!inBounds(state, target)) {
        throw new Error(`Target coordinate (${target.row}, ${target.col}) out of bounds`);
      }
      const { hand } = activePlayer(state);
      const blank = hand.find((t) => t.isBlank && coordEquals(t, action.blankTileCoord));
      if (!blank) throw new Error("Blank tile is not in active player's hand");
      const { type } = state.board[target.row]![target.col]!;
      if (type !== 'empty' && type !== 'discarded') {
        throw new Error(`Cell (${target.row}, ${target.col}) is already occupied`);
      }
      const move = classifyMove(state.board, target, state.companies);
      if (move.type === 'founding' && move.blocked) {
        throw new Error('Blank cannot found a company: all companies are already active');
      }
      const players = withActivePlayer(state, { hand: hand.filter((t) => t !== blank) });
      return resolvePlacement(retireSquare({ ...state, players }, target), target);
    }

    case 'DISCARD_DEAD_TILE': {
      requirePhase(state, 'place_tile', 'discard tile');
      const { hand } = activePlayer(state);
      const tile = hand.find((t) => t.row === action.coord.row && t.col === action.coord.col);
      if (!tile) {
        throw new Error(`Tile (${action.coord.row}, ${action.coord.col}) not found in player hand`);
      }
      return {
        ...state,
        players: withActivePlayer(state, { hand: hand.filter((t) => t !== tile) }),
        board: tile.isBlank ? state.board : applyTilePlacement(state.board, tile, { type: 'discarded' }),
        phase: 'buy_shares',
      };
    }

    case 'CHOOSE_FOUNDED_COMPANY': {
      if (state.phase !== 'choose_founding_company' || !state.pendingFounding) {
        throw new Error(`Cannot choose founded company during phase '${state.phase}'`);
      }
      const { companyId } = action;
      if (!state.pendingFounding.availableCompanyIds.includes(companyId)) {
        throw new Error(`Company ${companyId} is not available to be founded`);
      }
      const board = state.board.map((r) => [...r]);
      for (const c of state.pendingFounding.connectedCoords) {
        board[c.row]![c.col] = { type: 'company', companyId };
      }
      const player = activePlayer(state);
      // The founder's shares are given out even beyond the share limit.
      const shares = {
        ...player.shares,
        [companyId]: (player.shares[companyId] ?? 0) + state.config.founderBonusShares,
      };
      return recount({
        ...state,
        board,
        players: withActivePlayer(state, { shares }),
        pendingFounding: null,
        phase: 'buy_shares',
      });
    }

    case 'CHOOSE_MERGER_SURVIVOR':
      throw new Error('The share price decides which company survives; there is no choice');

    case 'DISPOSE_MERGER_SHARES': {
      const pending = state.pendingMerger;
      if (
        state.phase !== 'dispose_merger_shares' ||
        !pending?.currentDefunctCompanyId ||
        !pending.survivingCompanyId
      ) {
        throw new Error(`Cannot dispose merger shares during phase '${state.phase}'`);
      }
      const { currentDefunctCompanyId: defunctId, survivingCompanyId: survivorId } = pending;
      const shareholderId = pending.shareholderQueue[pending.currentShareholderIndex];
      const result = applyShareDisposition(
        state.players.find((p) => p.id === shareholderId)!,
        defunctId,
        pending.preMergerPrices[defunctId]!,
        state.companies[survivorId]!,
        action.choices,
        Boolean(state.config.hardShareLimits)
      );
      const next: GameState = {
        ...state,
        players: state.players.map((p) => (p.id === shareholderId ? result.player : p)),
        companies: { ...state.companies, [survivorId]: result.survivorCompany },
      };
      const currentShareholderIndex = pending.currentShareholderIndex + 1;
      if (currentShareholderIndex < pending.shareholderQueue.length) {
        return { ...next, pendingMerger: { ...pending, currentShareholderIndex } };
      }
      return continueMergers(recount(next), pending.coord);
    }

    case 'BUY_SHARES': {
      requirePhase(state, 'buy_shares', 'buy shares');
      const allowance = Object.fromEntries(
        state.config.companies.map((def) => [def.id, getPurchaseAllowance(state, def.id)])
      );
      const result = buyShares(
        activePlayer(state),
        state.companies,
        state.config.companies,
        action.purchases,
        allowance
      );
      if (!result.success) throw new Error(result.error);
      const turnPurchasedShares = { ...state.turnPurchasedShares };
      let turnPurchasedSharesCount = state.turnPurchasedSharesCount;
      for (const { companyId, count } of action.purchases) {
        turnPurchasedShares[companyId] = (turnPurchasedShares[companyId] ?? 0) + count;
        turnPurchasedSharesCount += count;
      }
      return {
        ...state,
        players: withActivePlayer(state, result.player),
        companies: result.companies,
        turnPurchasedShares,
        turnPurchasedSharesCount,
      };
    }

    case 'SELL_SHARES': {
      requirePhase(state, 'buy_shares', 'sell shares');
      return afterSale(
        state,
        sellShares(activePlayer(state), state.companies, state.config.companies, action.sales)
      );
    }

    case 'SELL_ALL_SHARES': {
      requirePhase(state, 'buy_shares', 'sell shares');
      return afterSale(
        state,
        sellAllShares(activePlayer(state), state.companies, state.config.companies)
      );
    }

    case 'SET_PLAYER_CONTROL': {
      const index = state.players.findIndex((p) => p.id === action.playerId);
      if (index === -1) throw new Error(`Player ${action.playerId} not found`);
      const toComputer = action.control === 'computer';
      if (toComputer) {
        if (state.config.allowBlanks) throw new Error('Cannot have blanks with computer players');
        if (index !== state.activePlayerIndex || state.phase !== 'place_tile') {
          throw new Error('A player can only hand over to the computer before placing');
        }
      }
      return {
        ...state,
        players: state.players.map((p, i) =>
          i === index
            ? { ...p, isAi: toComputer, aiDifficulty: toComputer ? 'smart' : undefined }
            : p
        ),
      };
    }

    case 'END_TURN': {
      const handEmpty = state.phase === 'place_tile' && activePlayer(state).hand.length === 0;
      if (state.phase === 'place_tile' && !handEmpty) {
        throw new Error('You must place or discard a piece');
      }
      if (!handEmpty) requirePhase(state, 'buy_shares', 'end turn');
      return startNextTurn(state);
    }
  }
}

/**
 * Pure game state reducer. Throws on actions the rules do not allow; the state passed in is
 * never changed.
 */
export function gameReducer(state: GameState, action: GameAction): GameState {
  if (state.phase === 'game_over') throw new Error('Game is already over');
  return { ...applyAction(state, action), history: [...state.history, action] };
}
