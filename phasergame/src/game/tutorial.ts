import {
  activeCompanies,
  activePlayer,
  key,
  maxBuy,
  newGame,
  priceAt,
  type CompanyId,
  type GameAction,
  type GameConfig,
  type GameState,
  type TileCoord,
} from './rules';

/**
 * The first game is a normal game under normal rules. Only the shuffle is arranged,
 * and the rival's first moves are fixed, so that a founding and a merger happen early.
 */
const at = (row: number, col: number): TileCoord => ({ row, col });
const YOU = [at(4, 4), at(4, 5), at(3, 5), at(4, 6)];
const RIVAL = [at(4, 8), at(4, 7), at(9, 2)];

export function tutorialGame(config: GameConfig, name: string): GameState {
  const s = newGame({ ...config, allowBlanks: false }, [
    { name, isAi: false },
    { name: 'Cornelius', isAi: true, aiDifficulty: 'dumb' },
  ]);
  const reserved = new Set([...YOU, ...RIVAL].map(key));
  const rest = [...s.players.flatMap((p) => p.hand), ...s.tilePool].filter((t) => !reserved.has(key(t)));
  const size = s.config.handSize;
  // Keep the filler chits away from the lesson so nothing interferes with it.
  const far = (t: TileCoord): boolean => t.row > 6 || t.row < 1 || t.col < 2 || t.col > 10;
  const calm = rest.filter(far);
  const near = rest.filter((t) => !far(t));
  const take = (n: number): TileCoord[] => calm.splice(0, Math.max(0, n));
  const mine = [...YOU, ...take(size - YOU.length)];
  const theirs = [...RIVAL, ...take(size - RIVAL.length)];
  const firstDraws = take(8);
  return {
    ...s,
    players: s.players.map((p, i) => ({ ...p, hand: (i === 0 ? mine : theirs).map((t, slot) => ({ row: t.row, col: t.col, slot, age: 1, blocked: false })) })),
    tilePool: [...firstDraws, ...mix([...calm, ...near])].map(({ row, col }) => ({ row, col })),
  };
}

function mix<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const taken = (s: GameState, t: TileCoord): boolean => {
  const c = s.board[t.row]![t.col]!;
  return c.type !== 'empty';
};

/** The rival's fixed moves; null hands control back to the normal computer player. */
export function rivalScript(s: GameState): GameAction | null {
  const me = activePlayer(s);
  if (!me.isAi || s.history.length > 60) return null;
  const mergedAlready = taken(s, YOU[3]!);
  if (mergedAlready) return null;
  if (s.phase === 'place_tile') {
    const next = RIVAL.find((t) => !taken(s, t) && me.hand.some((h) => key(h) === key(t)));
    return next ? { type: 'PLACE_TILE', coord: next } : null;
  }
  if (s.phase === 'choose_founding_company') {
    const ids = [...(s.pendingFounding?.availableCompanyIds ?? [])];
    ids.sort((a, b) => priceAt(s, a, 2) - priceAt(s, b, 2));
    return ids[0] ? { type: 'CHOOSE_FOUNDED_COMPANY', companyId: ids[0] } : null;
  }
  if (s.phase === 'buy_shares') return { type: 'END_TURN' };
  return null;
}

export type LessonId = 'lone' | 'end1' | 'found' | 'choose' | 'buy' | 'grow' | 'buyrival' | 'merge' | 'dispose' | 'after' | 'done';
export interface Lesson {
  id: LessonId;
  step: number;
  title: string;
  text: string;
  /** The only chit accepted in this step. */
  chit?: TileCoord;
  focus?: 'hand' | 'market' | 'end' | 'dialog' | 'none';
  company?: CompanyId;
}
export const LESSONS = 7;

/** Works out the current lesson from the position itself, so it can never get out of step. */
export function lesson(s: GameState): Lesson {
  const you = s.players[0]!;
  const mine = s.companies;
  const companies = activeCompanies(s);
  const own = companies.find((d) => {
    const c = s.board[4]![4]!;
    return c.type === 'company' && c.companyId === d.id;
  });
  const rival = companies.find((d) => {
    const c = s.board[4]![8]!;
    return c.type === 'company' && c.companyId === d.id && d.id !== own?.id;
  });
  const placed = YOU.filter((t) => taken(s, t)).length;

  if (s.phase === 'dispose_merger_shares')
    return {
      id: 'dispose',
      step: 6,
      title: 'Your old shares',
      text: 'The company you owned a part of is gone. Sell its shares at the last price, trade two of them for one share of the winner, or keep them in case the company is founded again.',
      focus: 'dialog',
    };
  if (s.phase === 'choose_founding_company')
    return {
      id: 'choose',
      step: 2,
      title: 'Pick your company',
      text: 'Expensive companies are hard to take over, because the higher share price wins a merger. Cheap shares can double quickly. For this first game any choice works.',
      focus: 'dialog',
    };
  if (placed === 0)
    return {
      id: 'lone',
      step: 1,
      title: 'Place your first chit',
      text: 'Each chit in your tray belongs to exactly one square of the field. Pick the glowing chit, look at its square on the map, then press “Drill here”.',
      chit: YOU[0],
      focus: 'hand',
    };
  if (placed === 1 && s.phase === 'buy_shares')
    return {
      id: 'end1',
      step: 1,
      title: 'A lone well',
      text: 'A single well belongs to nobody and earns nothing yet. There is no company to invest in, so end your turn and see what your rival does.',
      focus: 'end',
    };
  if (placed === 1)
    return {
      id: 'found',
      step: 2,
      title: 'Found a company',
      text: 'Two wells side by side become a company. Its founder gets free shares. Place the glowing chit right next to your first well.',
      chit: YOU[1],
      focus: 'hand',
    };
  if (placed === 2 && s.phase === 'buy_shares')
    return {
      id: 'buy',
      step: 3,
      title: 'Buy shares',
      text: `You win with the largest fortune, and fortunes are made with shares. ${own ? own.name : 'Your company'} is about to grow. Spend about half of your cash on its shares and keep the rest for later. Then end your turn.`,
      focus: 'market',
      company: own?.id,
    };
  if (placed === 2)
    return {
      id: 'grow',
      step: 4,
      title: 'Grow it',
      text: 'You collected a new chit, and from now on dividends too. Each well next to a company joins it and lifts its share price. Place the glowing chit.',
      chit: YOU[2],
      focus: 'hand',
    };
  if (placed === 3 && s.phase === 'buy_shares')
    return {
      id: 'buyrival',
      step: 5,
      title: 'Bet on a takeover',
      text: `${rival ? rival.name : 'Your rival’s company'} is cheaper than yours and only one square away. In a merger the lower share price goes under, and its two largest owners get a cash bonus. Buy more of its shares than your rival has${rival && s.phase === 'buy_shares' && maxBuy(s, rival.id) === 0 ? ' (sell some others first, you are out of cash)' : ''}, then end your turn.`,
      focus: 'market',
      company: rival?.id,
    };
  if (placed === 3)
    return {
      id: 'merge',
      step: 6,
      title: 'Force a merger',
      text: 'This chit touches both companies. The one with the higher share price swallows the other. Check the forecast to see who gets a bonus, then drill.',
      chit: YOU[3],
      focus: 'hand',
    };
  if (s.phase === 'buy_shares' && s.players[0] === you && !s.pendingMerger && s.activePlayerIndex === 0 && mine)
    return {
      id: 'after',
      step: 7,
      title: 'You know the game',
      text: 'Place a chit, trade shares, end your turn. That is every turn. If no chit suits you, discard one instead. The forecast always shows what a move will do. Finish this game on your own: the richest baron wins.',
      focus: 'end',
    };
  return { id: 'done', step: 7, title: '', text: '', focus: 'none' };
}
