import { livery, seatColor } from '../art/palette';
import { activeCompanies, companyName, defs, dividend, dividendAt, money, num, price, priceAt, ranking, rate, short, worth, type CompanyId, type GameState } from '../game/rules';
import type { Session } from '../game/session';
import { ownershipBar } from './dialogs';
import { button, emblem, h, modal, playerHat, seatOf, segmented } from './dom';

export type Tab = 'all' | 'holdings' | 'wealth' | 'graph';
const pct = (n: number): string => `${(Math.round(n * 10) / 10).toLocaleString('en-US')}%`;

/** Everything the original showed in its information windows, in one place. */
export function warRoom(ses: Session, tab: Tab = 'all', company?: CompanyId): void {
  let cur = tab;
  let id: CompanyId = company ?? activeCompanies(ses.state)[0]?.id ?? defs(ses.state)[0]!.id;
  let unit: 'shares' | 'percent' = 'shares';
  const body = h('div', { class: 'war' });
  const draw = (): void => {
    const s = ses.state;
    const parts: Record<Exclude<Tab, 'all'>, () => HTMLElement> = {
      holdings: () => holdings(s, id, (x) => { id = x; draw(); }),
      wealth: () => wealth(s),
      graph: () => graph(s, unit, (u) => { unit = u; draw(); }),
    };
    body.className = `war t-${cur}`;
    body.replaceChildren(
      segmented<Tab>('View', [{ v: 'all', label: 'War room' }, { v: 'holdings', label: 'Share holdings' }, { v: 'wealth', label: 'Wealth' }, { v: 'graph', label: 'Share graph' }], cur, (v) => { cur = v; draw(); }),
      h('div', { class: 'war-g' }, cur === 'all' ? [parts.wealth(), parts.holdings(), parts.graph()] : parts[cur]()),
    );
  };
  draw();
  modal({ title: 'War room', cls: 'huge' }, body);
}

function holdings(s: GameState, id: CompanyId, pick: (id: CompanyId) => void): HTMLElement {
  const p = price(s, id);
  const held = s.players.reduce((n, x) => n + (x.shares[id] ?? 0), 0);
  const free = s.companies[id]?.availableShares ?? 0;
  return h('section', { class: 'w-hold' }, h('h3', null, 'Share holdings'),
    h('div', { class: 'picks' }, defs(s).map((d) => h('button', { type: 'button', class: d.id === id ? 'on' : '', title: d.name, 'aria-label': d.name, onclick: () => pick(d.id) }, emblem(d.id, s.companies[d.id]?.isActive ? '' : 'dim', d.letter)))),
    h('div', { class: 'pick-n' }, h('b', null, companyName(s, id)), s.companies[id]?.isActive ? ` · ${rate(p)} per share` : ' · not on the field', button('Company statistics', () => companyInfo(s, id), { small: true })),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Baron', 'Shares', 'Value', 'Cash', 'Wealth'].map((t) => h('th', null, t)))),
      h('tbody', null, s.players.map((x) => h('tr', null, h('td', null, playerHat(s, x), x.name), h('td', null, num(x.shares[id] ?? 0)), h('td', null, money((x.shares[id] ?? 0) * p)), h('td', null, money(x.cash)), h('td', null, h('b', null, money(worth(s, x)))))))),
    h('p', { class: 'foot' }, `Total shares: ${num(held + free)} · Remaining: ${num(free)}`));
}

function wealth(s: GameState): HTMLElement {
  const best = Math.max(1, ...s.players.map((p) => worth(s, p)));
  return h('section', { class: 'w-wealth' }, h('h3', null, 'Barons’ wealth'), h('ul', { class: 'bars' }, ranking(s).map((p) => {
    const w = worth(s, p);
    return h('li', { title: `${p.name}: ${money(p.cash)} cash, ${money(w - p.cash)} in shares` }, playerHat(s, p), h('span', { class: 'nm' }, p.name), h('div', { class: 'track' }, h('i', { style: `width:${(100 * p.cash) / best}%;background:${seatColor(seatOf(s, p.id))}` }), h('i', { class: 'sh', style: `width:${(100 * (w - p.cash)) / best}%;--c:${seatColor(seatOf(s, p.id))}` })), h('b', null, money(w)));
  })), h('p', { class: 'foot' }, h('i', { class: 'key' }), ' cash  ', h('i', { class: 'key sh' }), ' value of shares'));
}

function graph(s: GameState, unit: 'shares' | 'percent', set: (u: 'shares' | 'percent') => void): HTMLElement {
  const top = Math.max(1, ...defs(s).flatMap((d) => s.players.map((p) => p.shares[d.id] ?? 0)));
  return h('section', { class: 'w-graph' }, h('div', { class: 'sec-h' }, h('h3', null, 'Shares held, by company'), segmented('Unit', [{ v: 'shares' as const, label: 'Totals' }, { v: 'percent' as const, label: 'Percentages' }], unit, set)),
    h('div', { class: 'groups' }, defs(s).map((d) => {
      const all = s.players.reduce((n, p) => n + (p.shares[d.id] ?? 0), 0) + Math.max(0, s.companies[d.id]?.availableShares ?? 0);
      return h('div', { class: `grp ${s.companies[d.id]?.isActive ? '' : 'dim'}` },
        h('div', { class: 'cols' }, s.players.map((p, i) => {
          const n = p.shares[d.id] ?? 0;
          const v = unit === 'shares' ? n / top : all ? n / all : 0;
          return h('div', { class: 'colm', title: `${p.name}: ${num(n)} shares of ${d.name} (${pct(all ? (100 * n) / all : 0)})` }, n > 0 && h('small', null, unit === 'shares' ? short(n) : pct((100 * n) / all)), h('i', { style: `height:${100 * v}%;background:${seatColor(i)}` }));
        })),
        h('div', { class: 'grp-n', title: d.name }, emblem(d.id, '', d.letter)));
    })),
    h('div', { class: 'legend' }, s.players.map((p) => h('span', null, playerHat(s, p), p.name))));
}

/** Company statistics: the same figures as in the original dialog. */
export function companyInfo(s: GameState, start?: CompanyId): void {
  let id = start ?? activeCompanies(s)[0]?.id ?? defs(s)[0]!.id;
  const body = h('div', { class: 'cinfo' });
  const draw = (): void => {
    const c = s.companies[id]!;
    const size = c.isActive ? c.size : 2;
    const p = priceAt(s, id, size);
    const dv = c.isActive ? dividend(s, id) : dividendAt(s, id, size);
    const inc = priceAt(s, id, size + 1) - p;
    const row = (k: string, v: string, why: string): HTMLElement => h('tr', { title: why }, h('th', null, k), h('td', null, v), h('td', { class: 'why2' }, why));
    body.replaceChildren(
      h('div', { class: 'picks' }, defs(s).map((d) => h('button', { type: 'button', class: d.id === id ? 'on' : '', title: d.name, 'aria-label': d.name, onclick: () => { id = d.id; draw(); } }, emblem(d.id, s.companies[d.id]?.isActive ? '' : 'dim', d.letter)))),
      h('div', { class: 'ci-h', style: `--c:${livery(id).main}` }, emblem(id, 'xxl'), h('div', null, h('h3', null, companyName(s, id)), h('p', null, c.isActive ? `${num(c.size)} wells on the field` : 'Not on the field. Figures show the start with two wells.'))),
      h('table', { class: 'tbl info' }, h('tbody', null,
        row('Price', `${rate(p)} / share`, 'What one share costs now'),
        row('Dividend', `${rate(dv)} / share`, s.config.payDividends ? 'Paid at the start of its owner’s turn' : 'Dividends are switched off in this game'),
        row('Return', pct(p ? (100 * dv) / p : 0), 'Dividend compared with the price'),
        row('Start value', rate(priceAt(s, id, 2)), 'Price of a share with two wells'),
        row('Increment', `${rate(inc)} / chit`, inc ? 'How much one more well adds to the price' : 'The price has reached its highest level'),
        row('Growth rate', pct(p ? (100 * inc) / p : 0), 'Increment compared with the price'))),
      ownershipBar(s, id, (x) => x.shares[id] ?? 0, c.availableShares),
    );
  };
  draw();
  modal({ title: 'Company statistics' }, body);
}

/** Wealth of every baron over the game, one line each, named at the line end. */
export function wealthChart(s: GameState, worths: number[][]): HTMLElement {
  const W = 560;
  const H = 210;
  const L = 52;
  const R = 26;
  const all = worths.length > 1 ? worths : [...worths, ...worths];
  const top = Math.max(1, ...all.flat());
  const step = 10 ** Math.floor(Math.log10(top));
  const tick = top / step > 5 ? 2 * step : top / step > 2 ? step : step / 2;
  const x = (i: number): number => L + (i / (all.length - 1)) * (W - L - R);
  const y = (v: number): number => H - 22 - (v / top) * (H - 38);
  let g = '';
  for (let v = 0; v <= top; v += tick) g += `<path d="M${L} ${y(v)}H${W - R}" class="gl"/><text x="${L - 7}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? `$${v / 1000}k` : `$${v}`}</text>`;
  s.players.forEach((_, i) => {
    g += `<path d="${all.map((w, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)} ${y(w[i]!).toFixed(1)}`).join('')}" fill="none" stroke="${seatColor(i)}" stroke-width="2.500" stroke-linejoin="round"/><circle cx="${x(all.length - 1)}" cy="${y(all[all.length - 1]![i]!)}" r="5" fill="${seatColor(i)}" stroke="#f3e7cb" stroke-width="2"/>`;
  });
  const tip = h('div', { class: 'ctip' });
  const box = h('div', { class: 'chart' }, h('div', { html: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Wealth of every baron, turn by turn">${g}<path class="cross" d="M0 0"/><text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">turns played</text></svg>` }), tip, h('div', { class: 'legend' }, s.players.map((p) => h('span', null, playerHat(s, p), p.name))));
  box.addEventListener('pointermove', (e) => {
    const svg = box.querySelector('svg')!;
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(all.length - 1, Math.round((((e.clientX - r.left) / r.width) * W - L) / ((W - L - R) / (all.length - 1)))));
    svg.querySelector('.cross')!.setAttribute('d', `M${x(i)} 14V${H - 22}`);
    tip.replaceChildren(h('b', null, i ? `After turn ${i}` : 'Start'), ...s.players.map((p, k) => ({ p, v: all[i]![k]! })).sort((a, b) => b.v - a.v).map((o) => h('div', null, playerHat(s, o.p), `${o.p.name} `, h('b', null, money(Math.round(o.v))))));
    tip.className = 'ctip show';
    tip.style.left = `${Math.min(70, ((x(i) / W) * 100))}%`;
  });
  box.addEventListener('pointerleave', () => { tip.className = 'ctip'; box.querySelector('.cross')!.setAttribute('d', 'M0 0'); });
  return box;
}
