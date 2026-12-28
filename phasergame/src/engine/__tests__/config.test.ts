import { describe, it, expect } from 'vitest';
import {
  CLASSIC_COMPANIES,
  createInitialGameState,
  DEFAULT_CONFIG,
  validateGameConfig,
} from '../config';
import type { GameConfig, GameState } from '../types';

const allChits = (s: GameState) => [...s.tilePool, ...s.players.flatMap((p) => p.hand)];

describe('Game Configuration & State Factory', () => {
  it('has the defaults of the Options dialog', () => {
    expect(DEFAULT_CONFIG).toMatchObject({
      boardCols: 15,
      boardRows: 12,
      handSize: 7,
      startingCash: 2500,
      totalSharesPerCompany: 1500,
      maxSharesPerPurchase: 500,
      purchaseLimit: false,
      allowBlanks: false,
      hideChitsOnPlay: false,
      randomDividends: false,
      payDividends: true,
      randomSharePrices: false,
      hardShareLimits: false,
      showDiscard: false,
      founderBonusShares: 10,
    });
    expect(validateGameConfig(DEFAULT_CONFIG)).toEqual([]);
  });

  it('refuses what the Options dialog refuses (1070:0002)', () => {
    const errors = (c: Partial<GameConfig>) => validateGameConfig({ ...DEFAULT_CONFIG, ...c }).length;
    expect(errors({ handSize: 0 })).toBe(1);
    expect(errors({ handSize: 15 })).toBe(1);
    expect(errors({ boardRows: 11 })).toBe(1);
    expect(errors({ boardCols: 27 })).toBe(1);
    expect(errors({ startingCash: 249 })).toBe(1);
    expect(errors({ totalSharesPerCompany: 499 })).toBe(1);
    expect(errors({ purchaseLimit: true, maxSharesPerPurchase: 99 })).toBe(1);
    expect(errors({ purchaseLimit: true, maxSharesPerPurchase: 1501 })).toBe(1);
    expect(errors({ handSize: 14, boardRows: 26, boardCols: 26, startingCash: 250 })).toBe(0);
  });

  it('has the eight companies in the original order, tiers and prices (1048:10c1)', () => {
    expect(CLASSIC_COMPANIES.map((c) => [c.name, c.tier, c.basePrice])).toEqual([
      ['Imperial Oil and Gas', 'high', 40],
      ['Colored Cube Oil Co.', 'high', 40],
      ['American Natural Gas Co.', 'mid', 20],
      ['Oil Arabia, Inc.', 'mid', 20],
      ['Pyramid Oil Co.', 'mid', 20],
      ['SupraCo Fuel Resources', 'low', 7.5],
      ['Weem Oil Refining', 'low', 7.5],
      ['Purple Oil Company, Int.', 'low', 7.5],
    ]);
  });

  it('deals every hand at the start from one chit per square', () => {
    const state = createInitialGameState(DEFAULT_CONFIG, ['A', 'B', 'C'], 1);
    expect(state.players.every((p) => p.hand.length === 7 && p.cash === 2500)).toBe(true);
    expect(state.tilePool).toHaveLength(180 - 21);
    expect(new Set(allChits(state).map((t) => `${t.row},${t.col}`)).size).toBe(180);
    expect(state.board.flat().every((c) => c.type === 'empty')).toBe(true);
    expect(Object.values(state.companies).every((c) => !c.isActive && c.availableShares === 1500)).toBe(true);
    expect(state.players[0]!.shares.imperial).toBe(0);
  });

  it('is deterministic for a seed', () => {
    const deal = (seed: number) => allChits(createInitialGameState(DEFAULT_CONFIG, ['A', 'B'], seed));
    expect(deal(42)).toEqual(deal(42));
    expect(deal(42)).not.toEqual(deal(43));
  });

  it('takes one to six players', () => {
    const create = (n: number) => () => createInitialGameState(DEFAULT_CONFIG, Array(n).fill('X'), 1);
    expect(create(0)).toThrow();
    expect(create(1)).not.toThrow();
    expect(create(6)).not.toThrow();
    expect(create(7)).toThrow();
  });

  it('drops blanks as soon as a computer plays (1008:687f)', () => {
    const config = { ...DEFAULT_CONFIG, allowBlanks: true, boardRows: 26, boardCols: 26 };
    expect(allChits(createInitialGameState(config, ['A', 'B'], 1)).some((t) => t.isBlank)).toBe(true);
    const withComputer = createInitialGameState(config, ['A', { name: 'C', isAi: true }], 1);
    expect(withComputer.config.allowBlanks).toBe(false);
    expect(allChits(withComputer).some((t) => t.isBlank)).toBe(false);
  });

  it('rolls random share costs and dividends in the original ranges (1048:10c1)', () => {
    const config = { ...DEFAULT_CONFIG, randomSharePrices: true, randomDividends: true };
    const range = { high: [20, 59, 7.019], mid: [10, 29, 2.019], low: [5, 13, 1.019], custom: [0, 0, 0] };
    for (let seed = 1; seed <= 100; seed++) {
      for (const def of createInitialGameState(config, ['A', 'B'], seed).config.companies) {
        const [min, max, most] = range[def.tier];
        expect(def.basePrice).toBeGreaterThanOrEqual(min!);
        expect(def.basePrice).toBeLessThanOrEqual(max!);
        expect(def.dividendBase).toBeGreaterThanOrEqual(0.02);
        expect(def.dividendBase).toBeLessThanOrEqual(most! + 1e-9);
        expect(def.dividendDelta).toBeCloseTo(def.dividendBase! / def.basePrice / (def.tier === 'low' ? 5 : 6), 9);
        expect(def.priceDelta).toBe(CLASSIC_COMPANIES.find((c) => c.id === def.id)!.priceDelta);
      }
    }
  });
});
