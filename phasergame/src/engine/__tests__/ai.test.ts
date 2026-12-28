import { describe, it, expect } from 'vitest';
import {
  decideTile, getBestFoundedCompany, getBestMergerDisposition, getBestShareTrades, getBestTileMove, simulateAiTurn,
} from '../ai';
import { formatSquare } from '../board';
import { createRng } from '../random';
import { dispose, place, play, position } from './scenario';

/*
 * Whole decisions of Smart players are checked against recorded games of the original in
 * originalGames.test.ts. Here are the rules those games do not single out.
 */
const MERGER_BOARD = {
  K5: 'american', K6: 'american', K7: 'american', M6: 'imperial', N6: 'imperial', O6: 'imperial',
};

describe('Computer players', () => {
  it('found a company rather than placing a lone chit', () => {
    const s = position({ board: { E5: 'single' }, players: [{ ai: 'smart', hand: ['A1', 'E6', 'M9'] }, { ai: 'smart' }] });
    expect(formatSquare(getBestTileMove(s, 0)!)).toBe('E6');
    expect(['imperial', 'royal']).toContain(getBestFoundedCompany(s, Object.keys(s.companies)));
  });

  it('discard the first chit if none can be placed', () => {
    const s = position({ players: [{ ai: 'smart', hand: ['A1', 'E6'] }, {}] });
    s.players[0]!.hand.forEach((t) => { t.blocked = true; });
    const { place: chosen, discard } = decideTile(s, 0);
    expect(chosen).toBeNull();
    expect(formatSquare(discard!)).toBe('A1');
    expect(getBestTileMove(s, 0)).toBeNull();
  });

  it('trade all if half the survivor price is over 80% of the defunct price, else sell all', () => {
    const merge = (board: Record<string, string>) =>
      play(position({ board, players: [{ ai: 'smart', shares: { american: 9 }, hand: ['L6'] }, {}] }), place('L6'));
    const sell = merge(MERGER_BOARD); // 21 against 18.40: trades
    expect(getBestMergerDisposition(sell, 0, 'american')).toEqual({ sell: 0, trade: 9, hold: 0 });
    const more = merge({ ...MERGER_BOARD, K4: 'american', K3: 'american' }); // 21 against 23.20: sells
    expect(getBestMergerDisposition(more, 0, 'american')).toEqual({ sell: 9, trade: 0, hold: 0 });
  });

  it('stay within cash and limits when trading, Dumb and Smart', () => {
    for (const ai of ['dumb', 'smart'] as const) {
      const s = play(position({
        config: { purchaseLimit: true, maxSharesPerPurchase: 100, totalSharesPerCompany: 500 }, board: MERGER_BOARD,
        players: [{ ai, cash: 50000, shares: { american: 30 }, hand: ['A1', 'A5'] }, { shares: { imperial: 450 } }],
      }), place('A1'));
      const { sales, purchases } = getBestShareTrades(s, 0, ai, createRng(3));
      let after = sales.length ? play(s, { type: 'SELL_SHARES', sales }) : s;
      after = purchases.length ? play(after, { type: 'BUY_SHARES', purchases }) : after;
      expect(after.players[0]!.shares.imperial).toBeLessThanOrEqual(50);
      expect(after.players[0]!.shares.american).toBeLessThanOrEqual(130);
      expect(after.players[0]!.cash).toBeGreaterThanOrEqual(0);
    }
  });

  it('Dumb players weigh their chits with dice, Smart ones do not', () => {
    const s = position({
      board: { E5: 'single', I5: 'single' },
      players: [{ ai: 'dumb', hand: ['A1', 'C9', 'E6', 'I6', 'M9'] }, { ai: 'smart' }],
    });
    const choices = (d: 'dumb' | 'smart') =>
      new Set(Array.from({ length: 60 }, (_, i) => formatSquare(getBestTileMove(s, 0, d, createRng(i))!)));
    expect(choices('smart').size).toBe(1);
    expect(choices('dumb').size).toBeGreaterThan(1);
  });

  it('let a human decide about their own shares in a merger', () => {
    const s = position({
      board: MERGER_BOARD,
      players: [{ ai: 'smart', shares: { american: 40, imperial: 40 }, hand: ['L6'] }, { shares: { american: 7 } }],
    });
    const waiting = simulateAiTurn(s);
    expect(waiting.phase).toBe('dispose_merger_shares');
    expect(waiting.players[1]!.shares.american).toBe(7);
    const done = simulateAiTurn(play(waiting, dispose(0, 0, 7)));
    expect(done.activePlayerIndex).toBe(1);
    expect(done.players[1]!.shares.american).toBe(7);
  });
});
