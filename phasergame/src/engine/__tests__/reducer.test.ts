import { describe, it, expect } from 'vitest';
import { getMaxPurchase } from '../market';
import { gameReducer, getFinalStandings, getSharePrices, hasPlayableTile, isGameOver } from '../reducer';
import type { GameState, HandTile } from '../types';
import { discard, dispose, END, found, place, play, position, sq } from './scenario';

const cell = (s: GameState, name: string) => s.board[sq(name).row]![sq(name).col]!;
const buy = (companyId: string, count: number) => ({ type: 'BUY_SHARES' as const, purchases: [{ companyId, count }] });
const sell = (companyId: string, count: number) => ({ type: 'SELL_SHARES' as const, sales: [{ companyId, count }] });

/** American (3 squares, $23) and Imperial (3, $42) either side of L6, as played in the original. */
const MERGER_BOARD = {
  K5: 'american', K6: 'american', K7: 'american', M6: 'imperial', N6: 'imperial', O6: 'imperial',
};
/** One square of each company, far from each other. */
const ALL_EIGHT = {
  A1: 'imperial', C1: 'royal', E1: 'american', G1: 'arabian', I1: 'tower', K1: 'supra', M1: 'weemoco', O1: 'purple',
};

describe('Turn flow (1008:38c8)', () => {
  it('needs a chit placed or discarded before anything else', () => {
    const s = position({ board: MERGER_BOARD, players: [{ hand: ['A1'], shares: { imperial: 5 } }, {}] });
    expect(() => play(s, END)).toThrow('You must place or discard a piece');
    expect(() => play(s, buy('imperial', 1))).toThrow();
    expect(() => play(s, sell('imperial', 1))).toThrow();
    expect(() => play(s, { type: 'SELL_ALL_SHARES' })).toThrow();
    expect(play(s, place('A1')).phase).toBe('buy_shares');
  });

  it('allows one chit per turn', () => {
    const s = play(position({ players: [{ hand: ['A1', 'C5'] }, {}] }), place('A1'));
    expect(() => play(s, place('C5'))).toThrow();
    expect(() => play(s, discard('C5'))).toThrow();
  });

  it('refills the hand at the start of the owner\'s next turn, not at the end of the turn', () => {
    let s = position({ players: [{ hand: ['A1', 'C5', 'E5', 'G5', 'I5', 'K5', 'M5'] }, {}] });
    s = play(s, place('E5'), END);
    expect(s.players[0]!.hand).toHaveLength(6);
    const next = s.tilePool[0]!;
    s = play(s, { type: 'DISCARD_DEAD_TILE', coord: s.players[1]!.hand[0]! }, END);
    expect(s.players[0]!.hand).toHaveLength(7);
    expect(s.players[0]!.hand[2]).toMatchObject({ row: next.row, col: next.col, slot: 2, age: 1 });
    expect(s.players[0]!.hand[0]!.age).toBe(2);
    expect(s.turnNumber).toBe(2);
  });

  it('pays dividends to the player whose turn begins, on their holdings at that time', () => {
    const board = { K5: 'american', K6: 'american', K7: 'american', L6: 'american' };
    const s = position({ board, players: [{ hand: ['A1'], shares: { american: 9 } }, { shares: { american: 51 } }] });
    const next = play(s, place('A1'), END);
    expect(next.players[0]!.cash).toBe(2500);
    expect(next.players[1]!.cash).toBeCloseTo(2513.26, 6); // As seen in the original
    expect(next.lastDividendPayout).toMatchObject({ playerId: 'p2', breakdown: { american: expect.closeTo(13.26, 6) } });
    const off = play(position({ config: { payDividends: false }, board, players: [{ hand: ['A1'] }, { shares: { american: 51 } }] }), place('A1'), END);
    expect(off.players[1]!.cash).toBe(2500);
  });

  it('never changes the state passed in and records the actions', () => {
    const s = position({ players: [{ hand: ['A1'] }, {}] });
    const copy = structuredClone(s);
    const next = play(s, place('A1'));
    expect(s).toEqual(copy);
    expect(next.history).toEqual([place('A1')]);
  });
});

describe('Placing and discarding', () => {
  it('leaves a lone chit as a single square', () => {
    const s = play(position({ players: [{ hand: ['A1'] }, {}] }), place('A1'));
    expect(cell(s, 'A1').type).toBe('unincorporated');
  });

  it('expands a company by the chit and the singles right next to it only', () => {
    const board = { A1: 'american', B1: 'american', D1: 'single', E1: 'single' };
    const s = play(position({ board, players: [{ hand: ['C1'] }, {}] }), place('C1'));
    expect(s.companies.american!.size).toBe(4);
    expect(cell(s, 'E1').type).toBe('unincorporated');
    expect(getSharePrices(s).american).toBe(26);
  });

  it('lets the player discard any chit instead of placing', () => {
    const s = play(position({ players: [{ hand: ['A1', 'C5'] }, {}] }), discard('C5'));
    expect(s.phase).toBe('buy_shares');
    expect(cell(s, 'C5').type).toBe('discarded');
    expect(s.players[0]!.hand).toHaveLength(1);
  });

  it('rejects chits not in hand', () => {
    const s = position({ players: [{ hand: ['A1'] }, {}] });
    expect(() => play(s, place('B2'))).toThrow();
    expect(() => play(s, discard('B2'))).toThrow();
  });
});

describe('Founding (1008:51fd)', () => {
  const start = position({ board: { A1: 'single', A3: 'single', A4: 'single' }, players: [{ hand: ['A2'] }, {}] });

  it('offers every inactive company and gives 10 shares', () => {
    const asked = play(start, place('A2'));
    expect(asked.pendingFounding!.availableCompanyIds).toHaveLength(8);
    expect(() => play(asked, END)).toThrow();
    const s = play(asked, found('purple'));
    expect(s.companies.purple).toMatchObject({ size: 3, isActive: true, availableShares: 1490 });
    expect(s.players[0]!.shares.purple).toBe(10);
    expect(cell(s, 'A4').type).toBe('unincorporated');
  });

  it('gives the 10 shares even beyond the share limit', () => {
    const s = position({
      config: { totalSharesPerCompany: 500 }, board: { A1: 'single' },
      players: [{ hand: ['A2'] }, { shares: { purple: 495 } }],
    });
    const after = play(s, place('A2'), found('purple'));
    expect(after.players[0]!.shares.purple).toBe(10);
    expect(after.companies.purple!.availableShares).toBe(0);
  });

  it('is impossible while all eight companies are active', () => {
    const s = position({ board: { ...ALL_EIGHT, A9: 'single' }, players: [{ hand: ['A10'] }, {}] });
    expect(() => play(s, place('A10'))).toThrow(/all companies/);
    expect(hasPlayableTile(s.players[0]!, s.board, s.companies)).toBe(false);
    expect(play(s, discard('A10')).phase).toBe('buy_shares');
  });
});

describe('Buying and selling (1008:422f)', () => {
  const start = (config = {}) =>
    play(position({
      config, board: { A1: 'imperial', A2: 'imperial' },
      players: [{ hand: ['K9'], shares: { imperial: 5 } }, {}],
    }), place('K9'));

  it('is limited by cash only: 62 shares at $40 with $2500 (seen in the original)', () => {
    const s = start();
    expect(getMaxPurchase(s, 'imperial')).toBe(62);
    const after = play(s, buy('imperial', 62));
    expect(after.players[0]!.cash).toBe(20);
    expect(after.companies.imperial!.availableShares).toBe(1500 - 67);
    expect(() => play(s, buy('imperial', 63))).toThrow(/cash/);
  });

  it('counts the shares of all players against the share limit, kept ones too', () => {
    const s = position({
      config: { totalSharesPerCompany: 500 }, board: { A1: 'purple', A2: 'purple' },
      players: [{ hand: ['K9'], cash: 9999 }, { shares: { purple: 480 } }],
    });
    expect(getMaxPurchase(play(s, place('K9')), 'purple')).toBe(20);
  });

  it('applies the purchase limit per company and turn; selling gives it back', () => {
    let s = start({ purchaseLimit: true, maxSharesPerPurchase: 20 });
    s = play(s, buy('imperial', 20));
    expect(() => play(s, buy('imperial', 1))).toThrow(/limit/i);
    s = play(s, sell('imperial', 5));
    expect(getMaxPurchase(s, 'imperial')).toBe(5);
    s = play(s, buy('imperial', 5));
    expect(s.players[0]!.shares.imperial).toBe(25);
  });

  it('sells everything of active companies at once', () => {
    const s = play(start(), { type: 'SELL_ALL_SHARES' });
    expect(s.players[0]).toMatchObject({ cash: 2700, shares: { imperial: 0 } });
  });
});

describe('Mergers (1008:2448)', () => {
  it('plays out like the same position in the original, with Hard Share Limits', () => {
    let s = position({
      config: { hardShareLimits: true, totalSharesPerCompany: 500 }, board: MERGER_BOARD,
      players: [
        { cash: 1000, shares: { imperial: 472, american: 51 }, hand: ['L6'] },
        { cash: 2000, shares: { american: 51 } },
        { cash: 3000, shares: { imperial: 5, american: 20 } },
      ],
    });
    s = play(s, place('L6'));
    expect(s.players.map((p) => p.cash)).toEqual([1613.75, 2613.75, 3613.75]);
    expect(s.mergerReports).toMatchObject([
      { defunctCompanyId: 'american', survivingCompanyId: 'imperial', defunctPrice: 23, survivorPrice: 42 },
    ]);
    expect(s.pendingMerger!.shareholderQueue).toEqual(['p1', 'p2', 'p3']);
    s = play(s, dispose(51, 0, 0), dispose(0, 51, 0), dispose(20, 0, 0));
    expect(s.players.map((p) => p.cash)).toEqual([2786.75, 2728.75, 4073.75]);
    expect(s.players.map((p) => p.shares.imperial)).toEqual([472, 23, 5]);
    expect(s.players.every((p) => p.shares.american === 0)).toBe(true);
    expect(s.phase).toBe('buy_shares');
    expect(getSharePrices(s)).toMatchObject({ imperial: 50, american: 0 });
  });

  it('keeps shares of a defunct company for when it is founded again', () => {
    let s = position({ board: MERGER_BOARD, players: [{ shares: { american: 51, imperial: 4 }, hand: ['L6'] }, {}] });
    s = play(s, place('L6'), dispose(0, 41, 10));
    expect(s.players[0]!.shares).toMatchObject({ american: 10, imperial: 24 });
    expect(s.companies.american).toMatchObject({ isActive: false, availableShares: 1490 });
  });

  it('leaves no choice of survivor, not even on equal prices', () => {
    const board = { K6: 'american', J6: 'american', M6: 'arabian', N6: 'arabian' };
    let s = position({ board, players: [{ hand: ['L6'] }, {}] });
    s = play(s, place('L6'));
    expect(s.phase).toBe('buy_shares');
    expect(s.companies.arabian!.size).toBe(5);
    expect(s.companies.american!.isActive).toBe(false);
    expect(() => play(s, { type: 'CHOOSE_MERGER_SURVIVOR', survivorCompanyId: 'american' })).toThrow();
  });

  it('merges several companies one after another at the prices from before', () => {
    const s = play(position({
      board: { ...MERGER_BOARD, L5: 'purple', L4: 'purple' },
      players: [{ shares: { american: 2, purple: 2 }, cash: 0, hand: ['L6'] }, {}],
    }), place('L6'), dispose(2, 0, 0));
    // Left neighbour before the upper one
    expect(s.mergerReports!.map((m) => m.defunctCompanyId)).toEqual(['american', 'purple']);
    expect(s.pendingMerger!.currentDefunctCompanyId).toBe('purple');
    const end = play(s, dispose(2, 0, 0));
    expect(end.companies.imperial!.size).toBe(9);
    expect(end.players[0]!.cash).toBeCloseTo(1227.5 + 46 + 376.5625 + 15, 6);
  });

  it('checks that a shareholder accounts for all shares', () => {
    const s = play(position({ board: MERGER_BOARD, players: [{ shares: { american: 5 }, hand: ['L6'] }, {}] }), place('L6'));
    expect(() => play(s, dispose(4, 0, 0))).toThrow();
  });
});

describe('Blanks', () => {
  const config = { allowBlanks: true };
  const blankTo = (s: GameState, name: string) => gameReducer(s, {
    type: 'PLACE_BLANK_TILE', blankTileCoord: s.players[s.activePlayerIndex]!.hand.find((t) => t.isBlank)!, targetCoord: sq(name),
  });

  it('goes on any free square; another holder of its chit draws a new one at once', () => {
    const s = position({ config, board: { K6: 'american', K7: 'american' }, players: [{ hand: ['BNK'] }, { hand: ['L6', 'G1'] }] });
    const drawn = s.tilePool[0]!;
    const after = blankTo(s, 'L6');
    expect(after.companies.american!.size).toBe(3);
    expect(after.players[0]!.hand).toHaveLength(0);
    expect(after.players[1]!.hand[0]).toMatchObject({ row: drawn.row, col: drawn.col, slot: 0 });
    expect(after.tilePool.some((t) => t.row === drawn.row && t.col === drawn.col)).toBe(false);
  });

  it('may go on a discarded square but not on an occupied one', () => {
    const s = position({ config, board: { H11: 'discarded', K6: 'american', K7: 'american' }, players: [{ hand: ['BNK'] }, {}] });
    expect(cell(blankTo(s, 'H11'), 'H11').type).toBe('unincorporated');
    expect(() => blankTo(s, 'K6')).toThrow(/occupied/);
  });

  it('cannot found a ninth company', () => {
    const s = position({ config, board: { ...ALL_EIGHT, D9: 'single' }, players: [{ hand: ['BNK'] }, {}] });
    expect(() => blankTo(s, 'D10')).toThrow(/all companies/);
  });

  it('takes the chit of its square out of the pool', () => {
    const s = position({ config, players: [{ hand: ['BNK'] }, {}] });
    const target = s.tilePool.find((t) => !t.isBlank)! as HandTile;
    const after = gameReducer(s, { type: 'PLACE_BLANK_TILE', blankTileCoord: s.players[0]!.hand[0]!, targetCoord: target });
    expect(after.tilePool.some((t) => t.row === target.row && t.col === target.col)).toBe(false);
  });

  it('can be discarded without marking a square', () => {
    const s = position({ config, players: [{ hand: ['BNK'] }, {}] });
    const after = gameReducer(s, { type: 'DISCARD_DEAD_TILE', coord: s.players[0]!.hand[0]! });
    expect(after.phase).toBe('buy_shares');
    expect(after.board).toEqual(s.board);
  });
});

describe('Changing between human and computer', () => {
  it('hands over before placing and takes back', () => {
    const s = position({ players: [{ hand: ['A1'] }, {}] });
    const computer = play(s, { type: 'SET_PLAYER_CONTROL', playerId: 'p1', control: 'computer' });
    expect(computer.players[0]).toMatchObject({ isAi: true, aiDifficulty: 'smart' });
    expect(play(computer, { type: 'SET_PLAYER_CONTROL', playerId: 'p1', control: 'human' }).players[0]!.isAi).toBe(false);
    expect(() => play(s, place('A1'), { type: 'SET_PLAYER_CONTROL', playerId: 'p1', control: 'computer' })).toThrow();
  });

  it('is not possible with blanks', () => {
    const s = position({ config: { allowBlanks: true }, players: [{}, {}] });
    expect(() => play(s, { type: 'SET_PLAYER_CONTROL', playerId: 'p1', control: 'computer' })).toThrow(/blanks/);
  });
});

describe('End of the game (1008:7591, 1008:35ac)', () => {
  /** Rows of Imperial with a gap of two between them: no free square is without a company next to it. */
  const full = Object.fromEntries(
    Array.from({ length: 12 }, (_, r) => r).filter((r) => r % 3 === 1)
      .flatMap((r) => Array.from({ length: 15 }, (_, c) => [`${String.fromCharCode(65 + c)}${r + 1}`, 'imperial']))
  );

  it('ends with one company left, more than a quarter of the squares played, and none to found', () => {
    const s = position({ board: full, players: [{}, {}] });
    expect(isGameOver({ ...s, turnNumber: 45 })).toBe(false);
    expect(isGameOver({ ...s, turnNumber: 46 })).toBe(true);
    const second = position({ board: { ...full, A1: 'royal' }, players: [{}, {}] });
    expect(isGameOver({ ...second, turnNumber: 100 })).toBe(false);
    const nearlyEmpty = position({ board: { A1: 'imperial', A2: 'imperial' }, players: [{}, {}] });
    expect(isGameOver({ ...nearlyEmpty, turnNumber: 100 })).toBe(false);
  });

  it('ends some turns after the last chit was drawn: half of players times chits', () => {
    const s = position({ players: [{}, {}, {}] });
    expect(isGameOver({ ...s, emptyPoolTurns: 9 })).toBe(false);
    expect(isGameOver({ ...s, emptyPoolTurns: 10 })).toBe(true);
  });

  it('does not end because a company is large', () => {
    const s = position({ board: { ...full, A12: 'american', B12: 'american' }, players: [{}, {}] });
    expect(s.companies.imperial!.size).toBeGreaterThan(45);
    expect(isGameOver({ ...s, turnNumber: 100 })).toBe(false);
  });

  it('ranks by cash plus share value, without final bonuses or a sale', () => {
    const s = position({
      board: full,
      players: [
        { hand: ['A1'], cash: 1000, shares: { imperial: 10 } }, // 60 squares count as 45: $126
        { cash: 2260 },
        { cash: 1000, shares: { american: 500 } }, // Not on the board: worth nothing
      ],
      config: { payDividends: false },
    });
    expect(getFinalStandings(s)).toEqual([
      { playerId: 'p1', wealth: 2260, rank: 1 },
      { playerId: 'p2', wealth: 2260, rank: 1 },
      { playerId: 'p3', wealth: 1000, rank: 3 },
    ]);
    const over = play({ ...s, turnNumber: 60 }, discard('A1'), END);
    expect(over.phase).toBe('game_over');
    expect(over.players[0]).toMatchObject({ cash: 1000, shares: { imperial: 10 } });
    expect(over.finalStandings).toHaveLength(3);
    expect(() => play(over, END)).toThrow('Game is already over');
  });
});
