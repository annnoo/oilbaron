import { shuffle } from './random';
import type { CellState, CompanyId, CompanyState, HandTile, TileCoord } from './types';

export type MoveClassificationType = MoveClassification['type'];

export interface MoveClassificationIsolated {
  type: 'isolated';
  coord: TileCoord;
}

export interface MoveClassificationExpansion {
  type: 'expansion';
  coord: TileCoord;
  companyId: CompanyId;
  connectedCoords: TileCoord[];
}

export interface MoveClassificationFounding {
  type: 'founding';
  coord: TileCoord;
  connectedCoords: TileCoord[];
  /** All eight companies are active, so the chit cannot be placed this turn. */
  blocked: boolean;
}

export interface MoveClassificationMerger {
  type: 'merger';
  coord: TileCoord;
  participatingCompanyIds: CompanyId[];
}

/** Never returned: the original has no safe companies. Kept so that UI code compiles. */
export interface MoveClassificationIllegalSafeMerger {
  type: 'illegal_safe_merger';
  coord: TileCoord;
  safeCompanyIds: CompanyId[];
  participatingCompanyIds: CompanyId[];
}

export type MoveClassification =
  | MoveClassificationIsolated
  | MoveClassificationExpansion
  | MoveClassificationFounding
  | MoveClassificationMerger
  | MoveClassificationIllegalSafeMerger;

/**
 * Creates an empty game board of given rows and columns.
 */
export function createEmptyBoard(rows: number, cols: number): CellState[][] {
  const board: CellState[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: CellState[] = [];
    for (let c = 0; c < cols; c++) {
      row.push({ type: 'empty' });
    }
    board.push(row);
  }
  return board;
}

/**
 * Returns cardinal neighbors (N, S, W, E) that lie strictly within the board boundaries.
 * Returns an empty array if the origin coordinate itself is out of bounds.
 */
export function getAdjacentCoords(
  coord: TileCoord,
  rows: number,
  cols: number
): TileCoord[] {
  if (coord.row < 0 || coord.row >= rows || coord.col < 0 || coord.col >= cols) {
    return [];
  }

  const deltas: readonly [number, number][] = [
    [-1, 0], // North
    [1, 0],  // South
    [0, -1], // West
    [0, 1],  // East
  ];

  const results: TileCoord[] = [];
  for (const [dr, dc] of deltas) {
    const nr = coord.row + dr;
    const nc = coord.col + dc;
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
      results.push({ row: nr, col: nc });
    }
  }

  return results;
}

/**
 * Traverses contiguous matching coordinates using a queue flood-fill (BFS).
 * If no predicate is supplied:
 * - Empty cells return []
 * - Unincorporated cells flood contiguous unincorporated cells
 * - Company cells flood contiguous cells belonging to the same companyId
 */
export function getContiguousCoordinates(
  board: readonly (readonly CellState[])[],
  startCoord: TileCoord,
  predicate?: (cell: CellState, coord: TileCoord) => boolean
): TileCoord[] {
  const rows = board.length;
  if (rows === 0) return [];
  const cols = board[0]?.length ?? 0;
  if (cols === 0) return [];

  if (
    startCoord.row < 0 ||
    startCoord.row >= rows ||
    startCoord.col < 0 ||
    startCoord.col >= cols
  ) {
    return [];
  }

  const startCell = board[startCoord.row]?.[startCoord.col];
  if (!startCell) return [];

  const matchFn: (cell: CellState, coord: TileCoord) => boolean =
    predicate ??
    ((cell: CellState) => {
      if (startCell.type === 'empty') return false;
      if (startCell.type === 'unincorporated') return cell.type === 'unincorporated';
      if (startCell.type === 'company') {
        return cell.type === 'company' && cell.companyId === startCell.companyId;
      }
      return false;
    });

  if (!matchFn(startCell, startCoord)) {
    return [];
  }

  const visited = new Set<string>();
  const queue: TileCoord[] = [startCoord];
  const result: TileCoord[] = [];

  visited.add(`${startCoord.row},${startCoord.col}`);

  while (queue.length > 0) {
    const current = queue.shift()!;
    result.push(current);

    const neighbors = getAdjacentCoords(current, rows, cols);
    for (const neighbor of neighbors) {
      const key = `${neighbor.row},${neighbor.col}`;
      if (!visited.has(key)) {
        const neighborCell = board[neighbor.row]?.[neighbor.col];
        if (neighborCell && matchFn(neighborCell, neighbor)) {
          visited.add(key);
          queue.push(neighbor);
        }
      }
    }
  }

  return result;
}

/** Always false: every merger is allowed in the original, whatever the sizes. */
export function isCompanySafe(_company?: CompanyState, _safeThreshold?: number): boolean {
  return false;
}

/**
 * Classifies what placing a chit at `coord` would do (1008:1abd, 1008:2448, 1008:51fd):
 * - 'isolated': no neighbours
 * - 'expansion': exactly one neighbouring company
 * - 'founding': neighbouring single squares and no company
 * - 'merger': two or more neighbouring companies
 *
 * Only the directly adjacent single squares join, never whole chains of them.
 */
export function classifyMove(
  board: readonly (readonly CellState[])[],
  coord: TileCoord,
  companies: Partial<Record<CompanyId, CompanyState>> = {},
  _safeThreshold?: number
): MoveClassification {
  const companyIds = new Set<CompanyId>();
  const connectedCoords: TileCoord[] = [{ row: coord.row, col: coord.col }];

  for (const n of getAdjacentCoords(coord, board.length, board[0]?.length ?? 0)) {
    const cell = board[n.row]![n.col]!;
    if (cell.type === 'company') companyIds.add(cell.companyId);
    else if (cell.type === 'unincorporated') connectedCoords.push(n);
  }

  const participatingCompanyIds = [...companyIds];
  if (participatingCompanyIds.length >= 2) {
    return { type: 'merger', coord, participatingCompanyIds };
  }
  if (participatingCompanyIds.length === 1) {
    return { type: 'expansion', coord, companyId: participatingCompanyIds[0]!, connectedCoords };
  }
  if (connectedCoords.length > 1) {
    const all = Object.values(companies);
    const blocked = all.length > 0 && all.every((c) => c?.isActive);
    return { type: 'founding', coord, connectedCoords, blocked };
  }
  return { type: 'isolated', coord };
}

/**
 * Whether a chit cannot be placed this turn. That is only so when it would found a
 * company while all eight are active; it can still be discarded (1008:38c8).
 */
export function isTileDead(
  board: readonly (readonly CellState[])[],
  coord: HandTile,
  companies: Partial<Record<CompanyId, CompanyState>> = {},
  _safeThreshold?: number
): boolean {
  if (coord.isBlank) return false;
  if (coord.blocked) return true;
  const move = classifyMove(board, coord, companies);
  return move.type === 'founding' && move.blocked;
}

/**
 * Immutably places a cell state at a coordinate, returning a new board.
 */
export function applyTilePlacement(
  board: readonly (readonly CellState[])[],
  coord: TileCoord,
  cellState: CellState = { type: 'unincorporated' }
): CellState[][] {
  const rows = board.length;
  const cols = board[0]?.length ?? 0;

  if (coord.row < 0 || coord.row >= rows || coord.col < 0 || coord.col >= cols) {
    throw new Error(`Coordinate (${coord.row}, ${coord.col}) out of bounds`);
  }

  return board.map((row, r) =>
    r === coord.row
      ? row.map((cell, c) => (c === coord.col ? cellState : cell))
      : [...row]
  );
}

export const ROW_LABELS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J',
  'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T',
  'U', 'V', 'W', 'X', 'Y', 'Z',
] as const;

/**
 * Checks whether a given coordinate is strictly within valid board boundaries.
 */
export function isValidCoord(coord: TileCoord, rows: number = 26, cols: number = 26): boolean {
  if (coord.isBlank) return true;
  return coord.row >= 0 && coord.row < rows && coord.col >= 0 && coord.col < cols;
}

/** All squares of the board, row by row. */
export function generateTilePool(rows: number, cols: number): TileCoord[] {
  const tiles: TileCoord[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) tiles.push({ row, col });
  }
  return tiles;
}

/**
 * Lays out every draw of the game in advance. The original draws `rows * cols` chits in
 * total; with blanks on, each draw has a 1 in 80 chance to be a blank instead of a square
 * (1008:21eb). The squares those blanks displace go to `reserve`.
 */
export function createDrawPile(
  rows: number,
  cols: number,
  allowBlanks: boolean,
  rng: () => number
): { pool: TileCoord[]; reserve: TileCoord[] } {
  const squares = shuffle(generateTilePool(rows, cols), rng);
  if (!allowBlanks) return { pool: squares, reserve: [] };

  let blanks = 0;
  const pool = Array.from({ length: rows * cols }, (): TileCoord => {
    if (Math.floor(rng() * 80) !== 2) return squares.shift()!;
    blanks++;
    return { row: -1, col: -blanks, isBlank: true };
  });
  return { pool, reserve: squares };
}

/**
 * Formats a TileCoord into standard grid notation (e.g. { row: 2, col: 4 } -> "C-5", blank -> "BLANK").
 */
export function formatCoord(coord: TileCoord): string {
  if (coord.isBlank) {
    return 'BLANK';
  }
  const rowLabel = ROW_LABELS[coord.row] ?? String.fromCharCode(65 + coord.row);
  return `${rowLabel}-${coord.col + 1}`;
}

/**
 * Alias for formatCoord.
 */
export const coordToString = formatCoord;

/**
 * Parses coordinate text (e.g. "C-5", "c5", "A-1", "Z-26") into a TileCoord.
 * Returns null if invalid or out of bounds (rows A-Z, cols 1-26).
 */
export function parseCoord(text: string, maxRows: number = 26, maxCols: number = 26): TileCoord | null {
  const trimmed = text.trim().toUpperCase();
  const match = trimmed.match(/^([A-Z])-?([1-9]|[12][0-9])$/);
  if (!match) return null;
  const row = match[1]!.charCodeAt(0) - 65;
  const col = parseInt(match[2]!, 10) - 1;
  if (row >= maxRows || col >= maxCols || col < 0) {
    return null;
  }
  return { row, col };
}

/**
 * Alias for parseCoord.
 */
export const stringToCoord = parseCoord;

/**
 * Checks whether two coordinates represent the exact same board cell.
 */
export function coordEquals(
  a: TileCoord | null | undefined,
  b: TileCoord | null | undefined
): boolean {
  if (!a || !b) return false;
  if (a.isBlank || b.isBlank) {
    if (!a.isBlank || !b.isBlank) return false;
    return a.row === b.row && a.col === b.col;
  }
  return a.row === b.row && a.col === b.col;
}

export interface NeighborDetail {
  direction: 'north' | 'south' | 'west' | 'east';
  coord: TileCoord;
  isEdge: boolean;
  cell: CellState | null;
}

/**
 * Returns detailed state for all 4 cardinal neighbors (N, S, W, E), including border edges.
 */
export function getNeighborDetails(
  board: readonly (readonly CellState[])[],
  coord: TileCoord
): NeighborDetail[] {
  const rows = board.length;
  const cols = board[0]?.length ?? 0;

  const directions: readonly [NeighborDetail['direction'], number, number][] = [
    ['north', -1, 0],
    ['south', 1, 0],
    ['west', 0, -1],
    ['east', 0, 1],
  ];

  return directions.map(([dir, dr, dc]) => {
    const nr = coord.row + dr;
    const nc = coord.col + dc;
    const isEdge = nr < 0 || nr >= rows || nc < 0 || nc >= cols;
    const neighborCoord = { row: nr, col: nc };
    const cell = isEdge ? null : (board[nr]?.[nc] ?? null);
    return {
      direction: dir,
      coord: neighborCoord,
      isEdge,
      cell,
    };
  });
}

/**
 * Square name as printed on the original's board: column letter, then row number ("O12").
 */
export function formatSquare(coord: TileCoord): string {
  return coord.isBlank ? 'BLANK' : `${String.fromCharCode(65 + coord.col)}${coord.row + 1}`;
}

/** Parses an original square name such as "O12". Returns null if it is not one. */
export function parseSquare(text: string, rows: number = 26, cols: number = 26): TileCoord | null {
  const match = text.trim().toUpperCase().match(/^([A-Z])([1-9]|[12][0-9])$/);
  if (!match) return null;
  const col = match[1]!.charCodeAt(0) - 65;
  const row = Number(match[2]) - 1;
  return row < rows && col < cols ? { row, col } : null;
}
