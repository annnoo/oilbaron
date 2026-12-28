import { hatSvg } from '../art/emblems';
import { seatColor } from '../art/palette';
import { LIMITS, defaultConfig, money, num, purchaseCap, type GameConfig } from '../game/rules';
import { button, h, modal, segmented, toast } from './dom';

type Kind = 'none' | 'human' | 'dumb' | 'smart';
export interface Setup {
  config: GameConfig;
  players: { name: string; kind: Kind }[];
  hide: boolean;
}
const NAMES = ['You', 'Cornelius', 'Augusta', 'Silas', 'Josephine', 'Ezra'];
const SEATS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];
const fresh = (): Setup => ({ config: defaultConfig(), hide: false, players: NAMES.map((name, i) => ({ name, kind: i === 0 ? 'human' : i < 3 ? 'smart' : i === 3 ? 'dumb' : 'none' })) });

export function newGameDialog(last: Setup | null, start: (s: Setup) => void): void {
  // Company data always comes from the engine, never from an old saved setup.
  const st: Setup = last ? { hide: last.hide, players: last.players.map((p) => ({ ...p })), config: { ...defaultConfig(), ...last.config, companies: defaultConfig().companies } } : fresh();
  const root = h('div', { class: 'newgame' });
  const m = modal({ title: 'New game', cls: 'huge' }, root);

  const draw = (): void => {
    const c = st.config;
    const base = defaultConfig();
    const cap = purchaseCap(c);
    const nums: Record<string, HTMLInputElement> = {};
    const number = (k: string, label: string, v: number, min: number, max: number, why: string, step = 1): HTMLElement => {
      nums[k] = h('input', { type: 'number', id: `o-${k}`, value: String(v), min, max, step });
      return h('div', { class: 'opt' }, h('label', { for: `o-${k}` }, h('b', null, label), h('small', null, why)), nums[k]!);
    };
    const checks: Record<string, HTMLInputElement> = {};
    const check = (k: string, label: string, on: boolean, why: string, onchange?: () => void): HTMLElement => {
      checks[k] = h('input', { type: 'checkbox', checked: on, onchange });
      return h('label', { class: 'check' }, checks[k]!, h('span', null, h('b', null, label), h('small', null, why)));
    };
    const range = (a: { min: number; max: number }): string => `${num(a.min)} to ${num(a.max)}`;

    const read = (): Setup | null => {
      const val = (k: string): number => Math.floor(Number(nums[k]!.value));
      const bad = (k: string, msg: string): null => {
        toast(msg, 'warn');
        nums[k]!.focus();
        return null;
      };
      const inside = (n: number, a: { min: number; max: number }): boolean => Number.isFinite(n) && n >= a.min && n <= a.max;
      if (!inside(val('chits'), LIMITS.chits)) return bad('chits', `The number of chits must be ${range(LIMITS.chits)}.`);
      if (!inside(val('cols'), LIMITS.size)) return bad('cols', `Columns must be ${range(LIMITS.size)}.`);
      if (!inside(val('rows'), LIMITS.size)) return bad('rows', `Rows must be ${range(LIMITS.size)}.`);
      if (!inside(val('cash'), LIMITS.cash)) return bad('cash', `Starting cash must be ${money(LIMITS.cash.min)} to ${money(LIMITS.cash.max)}.`);
      if (!inside(val('shares'), LIMITS.shares)) return bad('shares', `The share limit must be ${range(LIMITS.shares)}.`);
      const lim = checks.purchase!.checked;
      if (lim && !inside(val('buy'), { min: LIMITS.purchase.min, max: val('shares') })) return bad('buy', `The purchase limit must be at least ${num(LIMITS.purchase.min)} and not larger than the share limit.`);
      const seated = st.players.filter((p) => p.kind !== 'none');
      if (!seated.length) {
        toast('At least one baron has to play.', 'warn');
        return null;
      }
      if (seated.some((p) => !p.name.trim())) {
        toast('Every baron needs a name.', 'warn');
        return null;
      }
      let blanks = checks.blanks!.checked;
      if (blanks && seated.some((p) => p.kind === 'dumb' || p.kind === 'smart')) {
        toast('Computer players cannot use blank chits. Blanks have been switched off.', 'warn');
        checks.blanks!.checked = false;
        blanks = false;
        return null;
      }
      return {
        players: st.players,
        hide: checks.hide!.checked,
        config: { ...c, handSize: val('chits'), boardCols: val('cols'), boardRows: val('rows'), startingCash: val('cash'), totalSharesPerCompany: val('shares'), allowBlanks: blanks, payDividends: checks.div!.checked, randomDividends: checks.rdiv!.checked, randomSharePrices: checks.rcost!.checked, hardShareLimits: checks.hard!.checked, hideChitsOnPlay: checks.hide!.checked, purchaseLimit: lim, maxSharesPerPurchase: lim ? val('buy') : base.maxSharesPerPurchase },
      };
    };

    root.replaceChildren(
      h('section', { class: 'ng-p' }, h('h3', null, 'Barons'), h('p', { class: 'dimmed' }, 'They play in this order. Computer barons come in two strengths.'),
        h('ol', null, st.players.map((p, i) => h('li', { class: p.kind === 'none' ? 'off' : '' },
          h('span', { class: 'ico hat big', html: hatSvg(i, seatColor(i)) }),
          h('input', { type: 'text', value: p.name, maxlength: 12, 'aria-label': `${SEATS[i]} player’s name`, oninput: (e: Event) => (p.name = (e.target as HTMLInputElement).value) }),
          segmented<Kind>(`${SEATS[i]} player`, [{ v: 'none', label: 'None' }, { v: 'human', label: 'Human' }, { v: 'dumb', label: 'Dumb', title: 'Computer that misjudges some moves' }, { v: 'smart', label: 'Smart', title: 'Strong computer player' }], p.kind, (v) => { p.kind = v; root.querySelectorAll('.ng-p li')[i]!.classList.toggle('off', v === 'none'); }))))),
      h('section', { class: 'ng-o' }, h('div', { class: 'sec-h' }, h('h3', null, 'Options'), button('Restore defaults', () => { st.config = defaultConfig(); st.hide = false; draw(); }, { small: true })),
        h('div', { class: 'opts' },
          h('div', null,
            number('chits', 'Chits in hand', c.handSize, LIMITS.chits.min, LIMITS.chits.max, `${range(LIMITS.chits)}. More chits, more choice.`),
            number('cols', 'Columns', c.boardCols, LIMITS.size.min, LIMITS.size.max, `${range(LIMITS.size)}`),
            number('rows', 'Rows', c.boardRows, LIMITS.size.min, LIMITS.size.max, `${range(LIMITS.size)}`),
            number('cash', 'Starting cash', c.startingCash, LIMITS.cash.min, LIMITS.cash.max, 'More cash means less luck early on'),
            number('shares', 'Share limit', c.totalSharesPerCompany, LIMITS.shares.min, LIMITS.shares.max, 'Shares of each company that can be bought'),
            check('purchase', 'Purchase limit', cap !== null, 'Limits how much one baron can buy in a turn', () => (nums.buy!.disabled = !checks.purchase!.checked)),
            number('buy', 'Shares per company and turn', cap ?? base.maxSharesPerPurchase, LIMITS.purchase.min, LIMITS.shares.max, 'Used with the purchase limit')),
          h('div', null,
            check('div', 'Pay dividends', Boolean(c.payDividends), 'Shares earn a little cash at the start of your turn'),
            check('rdiv', 'Random dividends', Boolean(c.randomDividends), 'Dividends differ from game to game'),
            check('rcost', 'Random share costs', Boolean(c.randomSharePrices), 'Prices differ from game to game'),
            check('hard', 'Hard share limits', Boolean(c.hardShareLimits), 'Merger trades stop at the share limit too'),
            check('blanks', 'Blank chits', Boolean(c.allowBlanks), 'Jokers for any free square. Humans only.'),
            check('hide', 'Hide chits after placing', st.hide, 'For several people at one screen')))),
      h('footer', { class: 'row end' }, button('Cancel', () => m.close()), button('Start the game', () => { const s = read(); if (s) { m.close(); start(s); } }, { primary: true, id: 'ng-start' })),
    );
    nums.buy!.disabled = cap === null;
  };
  draw();
}

/** "Show play options" of the original. */
export function optionsShown(c: GameConfig, hide: boolean): void {
  const yes = (b: unknown): string => (b ? 'Yes' : 'No');
  const cap = purchaseCap(c);
  const rows: [string, string][] = [
    ['Number of chits', num(c.handSize)], ['Columns', num(c.boardCols)], ['Rows', num(c.boardRows)], ['Starting cash', money(c.startingCash)], ['Share limit', num(c.totalSharesPerCompany)], ['Purchase limit', cap === null ? 'None' : `${num(cap)} per company and turn`],
    ['Random dividends', yes(c.randomDividends)], ['Pay dividends', yes(c.payDividends)], ['Random share costs', yes(c.randomSharePrices)], ['Hide chits on play', yes(hide)], ['Blanks', yes(c.allowBlanks)], ['Hard share limits', yes(c.hardShareLimits)],
  ];
  modal({ title: 'Options of this game' }, h('dl', { class: 'chosen' }, rows.map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b)))));
}
