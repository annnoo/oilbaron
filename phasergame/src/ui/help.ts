import { defaultConfig, dividendAt, formatCoord, newGame, num, priceAt, purchaseCap, rate, type GameState, type MoveKind } from '../game/rules';
import { MAX_PRICED_SIZE } from '../engine/market';
import { button, emblem, h, kindIcon, modal } from './dom';

type Page = 'play' | 'companies' | 'mergers' | 'options' | 'tips' | 'keys' | 'about';
const PAGES: [Page, string][] = [['play', 'How to play'], ['companies', 'Companies'], ['mergers', 'Mergers'], ['options', 'Options'], ['tips', 'Strategy'], ['keys', 'Mouse and keys'], ['about', 'About']];

/** Rules in plain words; every figure is taken from the running game or the engine's defaults. */
export function helpDialog(state: GameState | null, start: Page = 'play'): void {
  const s = state ?? newGame(defaultConfig(), [{ name: 'A' }, { name: 'B' }], 1);
  const c = s.config;
  let page = start;
  const body = h('div', { class: 'help' });
  const p = (...t: (string | Node)[]): HTMLElement => h('p', null, ...t);
  const b = (t: string): HTMLElement => h('b', null, t);
  const kind = (k: MoveKind, title: string, text: string): HTMLElement => h('li', null, kindIcon(k), h('span', null, b(title), ' ', text));
  const cap = purchaseCap(c);
  const pages: Record<Page, () => HTMLElement[]> = {
    play: () => [
      p(b('Goal: '), 'be the richest baron at the end. Cash and the value of your shares both count.'),
      h('ol', { class: 'bigsteps' },
        h('li', null, b('Place a chit. '), `You hold ${c.handSize} chits. Each belongs to one square, for example ${formatCoord({ row: 4, col: 4 })}. Instead of placing one you may discard any chit; its square then stays empty for good.`),
        h('li', null, b('Trade shares. '), 'Buy and sell as many shares as you like of any company on the field.', cap !== null ? ` This game limits buying to ${num(cap)} shares per company and turn. Shares sold in the same turn may be bought back.` : ''),
        h('li', null, b('End your turn. '), c.payDividends ? 'When your next turn begins, you collect dividends and draw a new chit.' : 'You draw a new chit when your next turn begins.')),
      h('h3', null, 'What a chit can do'),
      h('ul', { class: 'kinds' },
        kind('lone', 'Lone well.', 'No neighbours. Belongs to nobody yet.'),
        kind('found', 'New firm.', `Two wells side by side found a company. Its founder gets ${num(c.founderBonusShares)} free shares.`),
        kind('grow', 'Grow.', 'A well next to a company joins it, and its share price rises. Lone wells touching the new one join too.'),
        kind('merge', 'Merger.', 'A well that links two companies merges them.'),
        kind('blocked', 'Blocked.', `Dark chits would found another company while all ${c.companies.length} are on the field. Discard them or wait.`)),
      p(b('Diagonal squares do not touch. '), 'Only squares above, below, left and right count.'),
      p(b('The end. '), `The game ends when a single company is left and no new one can be founded, or a few turns after the last chit is drawn. Then cash and shares are counted. There are no last bonuses.`)],
    companies: () => [
      p('Cheap companies grow faster in proportion. Expensive ones are worth more from the start.'),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Company', 'Price with 2 wells', 'Per extra well', 'Dividend with 2 wells'].map((t) => h('th', null, t)))),
        h('tbody', null, c.companies.map((d) => h('tr', null, h('td', null, emblem(d.id, '', d.letter), d.name), h('td', null, rate(priceAt(s, d.id, 2))), h('td', null, `+${rate(priceAt(s, d.id, 3) - priceAt(s, d.id, 2))}`), h('td', null, rate(dividendAt(s, d.id, 2))))))),
      p(`Up to ${num(c.totalSharesPerCompany)} shares of every company can be bought. The price stops rising at ${MAX_PRICED_SIZE} wells. The market panel shows who owns the most: the hat in the gold frame belongs to the largest owner.`)],
    mergers: () => [
      p('When a chit links two companies, the one with the higher share price survives, whatever its size. The other disappears, and its wells join the winner. No company is ever safe.'),
      h('ol', { class: 'bigsteps' },
        h('li', null, b('Bonus. '), 'The largest owner of the company that disappears is paid a bonus in cash, the second largest gets half as much. Equal holdings share their bonus. The higher the share price, the higher the bonus.'),
        h('li', null, b('Your old shares. '), 'Everyone who owns shares in it decides, starting with the baron on turn:')),
      h('ul', { class: 'plain' },
        h('li', null, b('Sell '), 'them at the last price.'),
        h('li', null, b('Trade '), 'two old shares for one share of the winner. This pays when one new share is worth more than two old ones. An odd share is lost.'),
        h('li', null, b('Keep '), 'them. They are worth nothing now, but they count again if the company is founded once more.')),
      p('If a chit links three or four companies, they merge one after another. On equal prices the position on the field decides.'),
      p('A paper disc with two arrows marks every square where one more chit would cause a merger. You can switch this off in the settings.')],
    options: () => [h('dl', { class: 'deflist' }, ([
      ['Chits in hand', 'How many chits each baron holds. The more chits, the more choice and the less luck.'],
      ['Columns and rows', 'Size of the field. Larger fields make longer games.'],
      ['Starting cash', 'More cash makes early luck less important.'],
      ['Share limit', 'How many shares of each company can be bought, by all barons together. Founder’s shares are given out even beyond it.'],
      ['Purchase limit', 'The most shares of a company you may buy in one turn. It makes quick takeovers harder.'],
      ['Pay dividends', 'Every share of a company on the field pays a small amount when its owner’s turn begins.'],
      ['Random dividends and share costs', 'Every company gets new figures for this game.'],
      ['Hard share limits', 'If on, trades in a merger stop at the share limit and the rest is sold. If off, trading may go beyond the limit.'],
      ['Blank chits', 'Jokers that fit any free square. Only for games without computer barons.'],
      ['Hide chits after placing', 'Covers your chits for the rest of your turn, so others at the screen cannot see them.'],
    ] as [string, string][]).flatMap(([a, t]) => [h('dt', null, a), h('dd', null, t)]))],
    tips: () => [h('ul', { class: 'tips' }, [
      'Buy early. The rise per well is constant, so cheap shares grow fastest in proportion.',
      'Trade in a merger when one share of the winner will be worth more than two of your old shares.',
      'Compare share prices, not sizes: the company with the higher price survives a merger.',
      'A few shares in a company nobody owns can earn you a bonus when it is taken over.',
      'Spare cash earns nothing. Shares can pay dividends, and you can sell them again on any of your turns.',
      'With hard share limits, be the first to trade into a company that is almost sold out.',
      'Watch the hats in the share market. One share more than your rival is enough for the lead.',
      'With two people at one screen, put a computer baron between you.',
    ].map((t) => h('li', null, t)))],
    keys: () => [h('table', { class: 'tbl keys' }, h('tbody', null, ([
      ['1 to 9, ← →', 'Pick a chit'], ['Enter or P', 'Place the chosen chit'], ['Arrows', 'Move a blank chit over the field'], ['D', 'Discard the chosen chit'], ['B', 'Buy or sell shares'], ['E', 'End your turn'], ['I', 'Hide or show your chits'], ['Space', 'Skip ahead through computer turns'],
      ['N / S / W', 'Share holdings / share graph / war room'], ['C', 'Company statistics'], ['H', 'This help'], ['M', 'Sound on or off'], ['Esc', 'Menu, or close a window'],
      ['Double-click a chit', 'Place it at once'], ['Drag a chit', 'Drop it on its square to place it'], ['Click a company', 'Buy or sell its shares'], ['Right-click a company', 'Holdings and statistics'],
    ] as [string, string][]).map(([k, t]) => h('tr', null, h('th', null, k), h('td', null, t)))))],
    about: () => [
      p(b('Oil Baron'), ' was written by Al Funk in 1992 as a shareware game for Windows 3.1. This is a remake that keeps its rules and gives it a new look and sound. It contains no artwork from the original.'),
      p('All drawings and sounds were made for this version. The typefaces are Alfa Slab One and Zilla Slab, both under the SIL Open Font License.'),
      p('Nothing has to be registered. Your games and settings are stored only in this browser.')],
  };
  const draw = (): void => {
    body.replaceChildren(h('nav', null, PAGES.map(([k, t]) => button(t, () => { page = k; draw(); }, { small: true, cls: k === page ? 'on' : '' }))), h('article', { tabindex: '0' }, h('h3', null, PAGES.find((x) => x[0] === page)![1]), ...pages[page]()));
  };
  draw();
  modal({ title: 'Rules and help', cls: 'wide tall' }, body);
}
