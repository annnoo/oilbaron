import { describe, it, expect } from 'vitest';
import { setupGame } from '../setup';
import { DEFAULT_CONFIG } from '../config';

describe('Engine Setup and Initialization', () => {
  it('starts with two humans by default, like the New Game dialog', () => {
    const state = setupGame();
    expect(state.players.map((p) => [p.name, p.isAi])).toEqual([['Player1', false], ['Player2', false]]);
  });

  it('propagates player aiDifficulty into PlayerState', () => {
    const state = setupGame(DEFAULT_CONFIG, [
      { name: 'Human 1', isAi: false },
      { name: 'CPU Dumb', isAi: true, aiDifficulty: 'dumb' },
      { name: 'CPU Smart', isAi: true, aiDifficulty: 'smart' },
      { name: 'CPU Default', isAi: true },
    ]);
    expect(state.players.map((p) => p.aiDifficulty)).toEqual([undefined, 'dumb', 'smart', 'smart']);
  });

  it('always plays with all eight companies', () => {
    const state = setupGame();
    expect(Object.keys(state.companies)).toHaveLength(8);
    expect(state.companies.purple?.name).toBe('Purple Oil Company, Int.');
  });
});
