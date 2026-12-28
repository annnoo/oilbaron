import { beforeEach, describe, expect, it } from 'vitest';
import {
  activeCompanies, activePlayer, apply, canPlay, decider, defaultConfig, discardAction, discardedSquares, emptyHanded, formatCoord, key, maxBuy, maxTrade, newGame, placeAction,
  previewMove, price, tryApply, type GameAction, type GameState, type PlayerInit,
} from '../rules';
import { Session, speak, type Step } from '../session';
import { lesson, rivalScript, tutorialGame } from '../tutorial';

/** A person who takes the first legal option, sells old shares and never trades. */
function simpleHuman(s: GameState): GameAction {
  switch (s.phase) {
    case 'place_tile': {
      if (emptyHanded(s)) return { type: 'END_TURN' };
      const { hand } = activePlayer(s);
      const t = hand.find((x) => canPlay(s, x));
      return t ? placeAction(t, t) : discardAction(hand[0]!);
    }
    case 'choose_founding_company':
      return { type: 'CHOOSE_FOUNDED_COMPANY', companyId: s.pendingFounding!.availableCompanyIds[0]! };
    case 'dispose_merger_shares':
      return { type: 'DISPOSE_MERGER_SHARES', choices: { sell: decider(s).shares[s.pendingMerger!.currentDefunctCompanyId!]!, trade: 0, hold: 0 } };
    default:
      return { type: 'END_TURN' };
  }
}

function play(state: GameState, human: (s: GameState) => GameAction, seen: (st: Step) => void, script: Session['script'] = null): Promise<Session> {
  return new Promise((resolve, reject) => {
    let guard = 0;
    const ses: Session = new Session(state, {
      present: async (st) => seen(st),
      thinking: async () => undefined,
      prompt: () => {
        if (guard++ > 3000) return reject(new Error('game does not end'));
        ses.act(human(ses.state)).catch(reject);
      },
      over: () => resolve(ses),
    });
    ses.script = script;
    ses.run().catch(reject);
  });
}

const table = (n: number): PlayerInit[] => [{ name: 'You' }, ...Array.from({ length: n - 1 }, (_, i) => ({ name: `Bot ${i}`, isAi: true, aiDifficulty: i % 2 ? ('dumb' as const) : ('smart' as const) }))];

describe('session', () => {
  it.each([[2, 11], [3, 12], [4, 13], [6, 14]])('plays %i barons to the end and always lets a person decide for themselves', async (n, seed) => {
    const steps: Step[] = [];
    const ses = await play(newGame(defaultConfig(), table(n), seed), simpleHuman, (st) => steps.push(st));
    expect(ses.state.phase).toBe('game_over');
    for (const st of steps) {
      // No sale, trade or purchase is ever made in the person's name: this human only sells in mergers.
      if (st.action?.type === 'DISPOSE_MERGER_SHARES' && !st.actor.isAi) expect(st.action.choices.trade).toBe(0);
      if (st.action?.type === 'BUY_SHARES') expect(st.actor.isAi).toBe(true);
    }
    expect(ses.log.length).toBeGreaterThan(20);
    expect(ses.worths.every((w) => w.length === n)).toBe(true);
  });

  it('forecasts exactly what then happens', async () => {
    let checked = 0;
    let bonuses = 0;
    await play(newGame(defaultConfig(), table(3), 5), (s) => {
      if (s.phase === 'place_tile') {
        const merging = activePlayer(s).hand.find((x) => previewMove(s, x, x).kind === 'merge');
        const t = merging ?? activePlayer(s).hand.find((x) => canPlay(s, x));
        if (!t) return simpleHuman(s);
        const p = previewMove(s, t, t);
        const next = apply(s, placeAction(t, t));
        if (p.kind === 'grow') {
          expect(price(next, p.company!)).toBeCloseTo(p.priceAfter!, 6);
          checked++;
        }
        if (p.kind === 'merge') {
          const paid = p.losses![0]!.bonuses.reduce((n, b) => n + b.amount, 0);
          const got = next.players.reduce((n, x, i) => n + x.cash - s.players[i]!.cash, 0);
          expect(got).toBeCloseTo(paid, 6);
          if (next.phase === 'buy_shares') expect(price(next, p.survivor!)).toBeCloseTo(p.priceAfter!, 6);
          bonuses++;
        }
        return placeAction(t, t);
      }
      return simpleHuman(s);
    }, () => undefined);
    expect(checked + bonuses).toBeGreaterThan(3);
  });

  it.each([false, true])('offers only purchases and trades the engine accepts (hard share limits: %s)', async (hardShareLimits) => {
    await play(newGame({ ...defaultConfig(), hardShareLimits, totalSharesPerCompany: 500 }, table(3), 8), (s) => {
      if (s.phase === 'buy_shares') {
        const d = activeCompanies(s).find((x) => maxBuy(s, x.id) > 0);
        if (d) return { type: 'BUY_SHARES', purchases: [{ companyId: d.id, count: maxBuy(s, d.id) }] };
      }
      if (s.phase === 'dispose_merger_shares') {
        const own = decider(s).shares[s.pendingMerger!.currentDefunctCompanyId!]!;
        const t = maxTrade(s);
        const a: GameAction = { type: 'DISPOSE_MERGER_SHARES', choices: { sell: own - t, trade: t, hold: 0 } };
        const r = tryApply(s, a);
        if ('error' in r) throw new Error(r.error);
        // Nothing beyond the chosen shares may be sold.
        const { currentDefunctCompanyId: old, preMergerPrices } = s.pendingMerger!;
        const i = s.players.findIndex((p) => p.id === decider(s).id);
        if (r.state.pendingMerger?.currentDefunctCompanyId === old) expect(r.state.players[i]!.cash - s.players[i]!.cash).toBeCloseTo((own - t) * preMergerPrices[old!]!, 6);
        return a;
      }
      return simpleHuman(s);
    }, () => undefined);
  });
});

describe('first game', () => {
  let seen: string[];
  beforeEach(() => (seen = []));

  it('leads through founding, buying and a merger under normal rules', async () => {
    const s = tutorialGame(defaultConfig(), 'You');
    const all = [...s.players.flatMap((p) => p.hand), ...s.tilePool].map(key);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(s.config.boardRows * s.config.boardCols);
    expect(discardedSquares(s)).toEqual([]);

    await play(s, (g) => {
      const l = lesson(g);
      if (!seen.includes(l.id)) seen.push(l.id);
      if (l.id === 'merge') expect(previewMove(g, l.chit!, l.chit!).losses![0]!.bonuses.some((b) => b.playerId === g.players[0]!.id)).toBe(true);
      if (l.chit && g.phase === 'place_tile') return placeAction(l.chit, l.chit);
      if (l.company && maxBuy(g, l.company) > 20 && (g.turnPurchasedSharesCount === 0)) return { type: 'BUY_SHARES', purchases: [{ companyId: l.company, count: Math.ceil(maxBuy(g, l.company) / 2) }] };
      return simpleHuman(g);
    }, () => undefined, rivalScript);
    for (const id of ['lone', 'end1', 'found', 'choose', 'buy', 'grow', 'buyrival', 'merge', 'dispose', 'after']) expect(seen).toContain(id);
  });
});

it('lets a player with only dark chits discard one', () => {
  const s = newGame(defaultConfig(), [{ name: 'A' }, { name: 'B' }], 3);
  // Eight companies along the left and right edge, and lone wells next to every chit in hand.
  const board = s.board.map((r) => [...r]);
  s.config.companies.forEach((d, i) => {
    const row = (i % 4) * 3;
    const col = i < 4 ? 0 : 13;
    board[row]![col] = board[row]![col + 1] = { type: 'company', companyId: d.id };
  });
  const hand = [3, 5, 7, 9].map((col, slot) => ({ row: 5, col, slot, age: 1, blocked: true }));
  for (const t of hand) board[4]![t.col] = { type: 'unincorporated' };
  const companies = Object.fromEntries(Object.entries(s.companies).map(([id, c]) => [id, { ...c, size: 2, isActive: true }]));
  const dark: GameState = { ...s, board, companies, players: s.players.map((p, i) => (i ? p : { ...p, hand })) };
  for (const t of hand) {
    expect(previewMove(dark, t, t).kind).toBe('blocked');
    expect(previewMove(dark, t, t).reason).toContain('Discard it');
  }
  expect('error' in tryApply(dark, { type: 'END_TURN' })).toBe(true);
  const next = apply(dark, discardAction(hand[0]!));
  expect(next.phase).toBe('buy_shares');
  expect(discardedSquares(next)).toHaveLength(1);
});

it('replays a computer turn exactly as the engine played it', async () => {
  const { planComputerTurn } = await import('../rules');
  let s = newGame(defaultConfig(), [{ name: 'A', isAi: true, aiDifficulty: 'smart' }, { name: 'B', isAi: true, aiDifficulty: 'smart' }], 21);
  const ses = new Session(s, { present: async () => undefined, thinking: async () => undefined, prompt: () => undefined, over: () => undefined });
  for (let i = 0; i < 400 && s.phase !== 'game_over'; i++) s = planComputerTurn(s).final;
  await ses.run();
  // Smart players use no random numbers, so both ways must give the same game.
  expect(ses.state).toEqual(s);
});

it('addresses the player directly in the log', () => {
  expect(speak('You', 'builds at E-5 and starts a new company')).toBe('build at E-5 and start a new company');
  expect(speak('Silas', 'drills a lone well')).toBe('drills a lone well');
  expect(formatCoord({ row: 4, col: 4 })).toBeTruthy();
});
