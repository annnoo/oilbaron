/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { replay, type RecordedGame } from './originalReplay';

/**
 * Whole games recorded from the running original. Every price, share count, dividend and
 * bonus must come out the same, and Smart players must decide the same.
 */
const games = import.meta.glob<RecordedGame>('./fixtures/*.json', { eager: true, import: 'default' });

describe('Games recorded from the original', () => {
  it('are there', () => expect(Object.keys(games).length).toBeGreaterThanOrEqual(12));

  for (const game of Object.values(games)) {
    it(`replays ${game.name}`, () => {
      const result = replay(game);
      expect(result.problems).toEqual([]);
      expect(result.turns).toBe(game.turns.length);
      if (game.ended) expect(result.final.phase).toBe('game_over');
    });
  }
});
