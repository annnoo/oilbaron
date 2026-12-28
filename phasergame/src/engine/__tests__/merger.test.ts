import { describe, it, expect } from 'vitest';
import {
  applyShareDisposition,
  calculateMajorityBonus,
  calculateMergerBonuses,
  consolidateMergerTerritory,
  findJoinedCompany,
  findNextMerger,
  getShareholderQueue,
  validateShareDisposition,
} from '../merger';
import { createEmptyBoard } from '../board';
import { CLASSIC_COMPANIES } from '../config';
import type { CellState, CompanyState, PlayerState } from '../types';

const def = (id: string) => CLASSIC_COMPANIES.find((c) => c.id === id)!;
const company = (companyId: string): CellState => ({ type: 'company', companyId });
const holders = (id: string, ...held: number[]): PlayerState[] =>
  held.map((n, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isAi: false, cash: 0, shares: { [id]: n }, hand: [] }));
const bonuses = (id: string, price: number, ...held: number[]): number[] =>
  Object.values(calculateMergerBonuses(def(id), price, holders(id, ...held)));

/** Board with companies around square (5,5). */
function around(cells: { up?: string; down?: string; left?: string; right?: string; own?: string }): CellState[][] {
  const board = createEmptyBoard(12, 15);
  if (cells.up) board[4]![5] = company(cells.up);
  if (cells.down) board[6]![5] = company(cells.down);
  if (cells.left) board[5]![4] = company(cells.left);
  if (cells.right) board[5]![6] = company(cells.right);
  if (cells.own) board[5]![5] = company(cells.own);
  return board;
}
const at = { row: 5, col: 5 };

describe('Which company survives', () => {
  it('goes by share price, not by size', () => {
    const board = around({ left: 'purple', right: 'imperial' });
    expect(findJoinedCompany(board, at, { purple: 38.98, imperial: 40 })).toBe('imperial');
    expect(findNextMerger(around({ left: 'purple', right: 'imperial', own: 'imperial' }), at, { purple: 38.98, imperial: 40 }))
      .toEqual({ survivorId: 'imperial', defunctId: 'purple' });
  });

  it('on equal prices the square joins the first of left, up, down, right, which then goes under', () => {
    const prices = { american: 23, arabian: 23 };
    expect(findJoinedCompany(around({ left: 'american', right: 'arabian' }), at, prices)).toBe('american');
    expect(findJoinedCompany(around({ up: 'american', left: 'arabian' }), at, prices)).toBe('arabian');
    expect(findNextMerger(around({ left: 'american', right: 'arabian', own: 'american' }), at, prices))
      .toEqual({ survivorId: 'arabian', defunctId: 'american' });
  });

  it('takes the last of up, down, left, right first when several companies meet', () => {
    const prices = { imperial: 60, american: 20, purple: 10, tower: 30 };
    const board = around({ up: 'american', down: 'purple', left: 'tower', own: 'imperial' });
    expect(findNextMerger(board, at, prices)?.defunctId).toBe('tower');
  });

  it('finds nothing to merge next to its own company only', () => {
    expect(findNextMerger(around({ up: 'american', own: 'american' }), at, { american: 20 })).toBeNull();
  });
});

describe('Merger bonuses (1048:0bd8, 1008:2448)', () => {
  it('depends on tier and price', () => {
    expect(calculateMajorityBonus(def('imperial'), 40)).toBeCloseTo(2000, 6);
    expect(calculateMajorityBonus(def('american'), 23)).toBeCloseTo(1227.5, 6);
    expect(calculateMajorityBonus(def('purple'), 7.5)).toBeCloseTo(376.5625, 6);
  });

  it('pays the full bonus to the largest and half to the second-largest holder', () => {
    expect(bonuses('american', 20, 30, 20, 10)).toEqual([1100, 550, 0]);
  });

  it('pays a sole holder the first bonus only', () => {
    expect(bonuses('american', 20, 30, 0, 0)).toEqual([1100, 0, 0]);
  });

  it('splits a tied first place and still pays the second (played in the original: $613.75 each)', () => {
    expect(bonuses('american', 23, 51, 51, 20)).toEqual([613.75, 613.75, 613.75]);
  });

  it('splits a tied second place', () => {
    expect(bonuses('american', 20, 30, 10, 10)).toEqual([1100, 275, 275]);
  });

  it('pays both bonuses if the largest holding is a single share', () => {
    expect(bonuses('american', 20, 1, 0)).toEqual([1650, 0]);
    expect(bonuses('american', 20, 1, 1)).toEqual([825, 825]);
  });

  it('pays nothing if nobody holds shares', () => {
    expect(bonuses('american', 20, 0, 0)).toEqual([0, 0]);
  });
});

describe('What happens to defunct shares', () => {
  const player: PlayerState = {
    id: 'p1', name: 'P1', isAi: false, cash: 1000, shares: { american: 51, imperial: 4 }, hand: [],
  };
  const survivor = (availableShares: number): CompanyState => ({
    id: 'imperial', name: 'Imperial', tier: 'high', color: '', size: 7, isActive: true, isSafe: false, availableShares,
  });

  it('sells at the old price', () => {
    const r = applyShareDisposition(player, 'american', 23, survivor(1000), { sell: 51, trade: 0, hold: 0 });
    expect(r.player.cash).toBe(2173);
    expect(r.player.shares).toEqual({ american: 0, imperial: 4 });
  });

  it('keeps 10 and trades 41 for 20, losing the odd share (played in the original)', () => {
    const r = applyShareDisposition(player, 'american', 23, survivor(1000), { sell: 0, trade: 41, hold: 10 });
    expect(r.player.shares).toEqual({ american: 10, imperial: 24 });
    expect(r.player.cash).toBe(1000);
    expect(player.shares.american).toBe(51);
  });

  it('with Hard Share Limits sells what cannot be traded (played: "5 shares could not be traded")', () => {
    const all = { sell: 0, trade: 51, hold: 0 };
    const hard = applyShareDisposition(player, 'american', 23, survivor(23), all, true);
    expect(hard.player.shares).toEqual({ american: 0, imperial: 27 });
    expect(hard.player.cash).toBe(1115);
    const soft = applyShareDisposition(player, 'american', 23, survivor(23), all, false);
    expect(soft.player.shares.imperial).toBe(29);
    expect(soft.player.cash).toBe(1000);
  });

  it('needs every share accounted for', () => {
    expect(validateShareDisposition(10, { sell: 5, trade: 5, hold: 0 }).valid).toBe(true);
    expect(validateShareDisposition(10, { sell: 5, trade: 4, hold: 0 }).valid).toBe(false);
    expect(validateShareDisposition(10, { sell: 12, trade: -2, hold: 0 }).valid).toBe(false);
    expect(validateShareDisposition(3, { sell: 1.5, trade: 1.5, hold: 0 }).valid).toBe(false);
    expect(() => applyShareDisposition(player, 'american', 23, survivor(9), { sell: 1, trade: 0, hold: 0 })).toThrow();
  });

  it('asks the holders in turn order, starting with the active player', () => {
    expect(getShareholderQueue('american', holders('american', 5, 0, 7, 1), 2)).toEqual(['p3', 'p4', 'p1']);
  });

  it('hands the whole territory over', () => {
    const board = around({ left: 'american', right: 'imperial', own: 'imperial' });
    const merged = consolidateMergerTerritory(board, 'american', 'imperial');
    expect(merged.flat().filter((c) => c.type === 'company' && c.companyId === 'imperial')).toHaveLength(3);
    expect(board[5]![4]).toEqual(company('american'));
  });
});
