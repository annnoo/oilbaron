import { soundEffects as sfx } from '../assets/audio';
import { livery, seatColor } from '../art/palette';
import {
  activeCompanies, activePlayer, companyName, decider, def, defs, dividendAt, dividend, maxBuy, maxSell, maxTrade, money, num, price, priceAt,
  shareholders, survivorOptions, survivorPriceAfter, whyNoBuy, tryApply,
  type CompanyId, type GameAction, type GameState, type PlayerState,
} from '../game/rules';
import type { MergerReport } from '../game/session';
import { settings } from '../game/settings';
import type { Lesson } from '../game/tutorial';
import { button, emblem, h, modal, playerHat, segmented, toast, type Modal } from './dom';

const lessonBox = (l: Lesson | null): HTMLElement | false => l !== null && h('div', { class: 'lesson-in' }, h('b', null, `${l.title}. `), l.text);

/** Who owns a company, as one bar with a hat and a number on every part. */
export function ownershipBar(s: GameState, id: CompanyId, shares: (p: PlayerState) => number, free: number): HTMLElement {
  const total = s.players.reduce((n, p) => n + shares(p), 0) + Math.max(0, free);
  const parts = s.players
    .map((p, i) => ({ p, i, n: shares(p) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  return h('div', { class: 'obar', role: 'img', 'aria-label': `${companyName(s, id)}: ${parts.map((x) => `${x.p.name} ${x.n}`).join(', ')}, for sale ${free}` },
    parts.map((x) => h('div', { style: `flex:${Math.max(x.n / total, 0.12)};--c:${seatColor(x.i)}`, title: `${x.p.name}: ${num(x.n)} shares (${Math.round((100 * x.n) / total)}%)` }, playerHat(s, x.p), h('b', null, num(x.n)))),
    free > 0 && h('div', { class: 'free', style: `flex:${Math.max(free / total, 0.12)}`, title: `${num(free)} shares for sale` }, h('b', null, num(free)), h('small', null, 'for sale')));
}

function stepper(value: number, max: number, onchange: (n: number) => void, label: string, step = 1): { el: HTMLElement; set(v: number, max?: number): void } {
  const clamp = (n: number): number => Math.max(0, Math.min(top, Number.isFinite(n) ? Math.floor(n / step) * step : 0));
  let top = max;
  let cur = value;
  const input = h('input', { type: 'number', min: 0, max, step, value: String(value), 'aria-label': label, inputmode: 'numeric' });
  const put = (n: number, tell = true): void => {
    cur = clamp(n);
    input.value = String(cur);
    if (tell) onchange(cur);
  };
  input.addEventListener('input', () => {
    if (Number(input.value) > top) input.value = String(top);
    cur = clamp(Number(input.value));
    onchange(cur);
  });
  input.addEventListener('blur', () => put(Number(input.value)));
  input.addEventListener('focus', () => input.select());
  return {
    el: h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': 'Less', onclick: () => put(cur - step) }, '−'), input, h('button', { type: 'button', 'aria-label': 'More', onclick: () => put(cur + step) }, '+')),
    set: (v, m) => {
      if (m !== undefined) top = m;
      put(v, false);
    },
  };
}

/* ---------- share market ---------- */

export function tradeDialog(get: () => GameState, start: CompanyId | null, act: (a: GameAction) => Promise<void>): Modal {
  const first = activeCompanies(get());
  let id = start ?? first.find((d) => maxBuy(get(), d.id) > 0)?.id ?? first[0]!.id;
  let mode: 'buy' | 'sell' = maxBuy(get(), id) > 0 || !maxSell(get(), id) ? 'buy' : 'sell';
  let count = 0;
  const root = h('div', { class: 'trade' });
  const m = modal({ title: 'Share market', cls: 'wide' }, root);

  const draw = (): void => {
    const s = get();
    const me = activePlayer(s);
    const max = mode === 'buy' ? maxBuy(s, id) : maxSell(s, id);
    const p = price(s, id);
    const c = s.companies[id]!;
    count = Math.min(count, max);
    const own = me.shares[id] ?? 0;
    const live = h('div', { class: 'live' });
    const refresh = (n: number): void => {
      count = n;
      slider.value = String(n);
      const sign = mode === 'buy' ? 1 : -1;
      const after = (x: PlayerState): number => (x.shares[id] ?? 0) + (x.id === me.id ? sign * n : 0);
      const board = [...s.players].sort((a, b) => after(b) - after(a));
      const lead = after(board[0]!) > 0 ? board[0]! : null;
      const tie = lead && after(board[1] ?? lead) === after(lead) && board[1];
      const mineLead = lead?.id === me.id;
      live.replaceChildren(
        ownershipBar(s, id, after, c.availableShares - sign * n),
        h('p', { class: 'verdict' }, !lead ? 'Nobody owns this company yet.' : tie ? `${lead.name} and ${board[1]!.name} share the lead with ${num(after(lead))} each.` : mineLead ? h('b', { class: 'good' }, `You ${n && shareholders(s, id)[0]?.id !== me.id ? 'become' : 'are'} the largest owner.`) : `${lead.name} is the largest owner. You would need ${num(after(lead) - after(me) + 1)} more to pass.`),
        h('div', { class: 'sum' }, h('span', null, mode === 'buy' ? 'Cost' : 'You receive', h('b', null, money(n * p))), h('span', null, 'Cash after', h('b', null, money(me.cash - sign * n * p))), h('span', null, 'Your shares after', h('b', null, num(own + sign * n)))),
      );
      go.disabled = n === 0;
      go.querySelector('.btn-label')!.textContent = n ? `${mode === 'buy' ? 'Buy' : 'Sell'} ${num(n)} for ${money(n * p)}` : mode === 'buy' ? 'Buy shares' : 'Sell shares';
    };
    const slider = h('input', { type: 'range', min: 0, max, value: String(count), 'aria-label': 'Number of shares', disabled: max === 0, oninput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); st.set(v); refresh(v); } });
    const st = stepper(count, max, refresh, 'Number of shares');
    const quick = [...new Set([1, Math.floor(max / 4), Math.floor(max / 2), max])].filter((n) => n > 0);
    const go = button('', () => {
      if (!count) return;
      const n = count;
      count = 0;
      const a: GameAction = mode === 'buy' ? { type: 'BUY_SHARES', purchases: [{ companyId: id, count: n }] } : { type: 'SELL_SHARES', sales: [{ companyId: id, count: n }] };
      const r = tryApply(s, a);
      if ('error' in r) {
        sfx.refuse();
        toast(whyNoBuy(s, id), 'warn');
        return;
      }
      void act(a).then(() => m.el.isConnected && draw());
    }, { primary: true, id: 'trade-go' });

    root.replaceChildren(
      h('ul', { class: 'tabs', role: 'tablist' }, activeCompanies(s).map((d) =>
        h('li', null, h('button', { type: 'button', role: 'tab', 'aria-selected': String(d.id === id), class: d.id === id ? 'on' : '', onclick: () => { id = d.id; count = 0; if (mode === 'sell' && !maxSell(get(), id)) mode = 'buy'; draw(); } },
          emblem(d.id), h('span', null, h('b', null, d.name), h('small', null, `${money(price(s, d.id))} · you own ${num(me.shares[d.id] ?? 0)}`)))))),
      h('div', { class: 'ticket', style: `--c:${livery(id).main};--d:${livery(id).dark}` },
        h('div', { class: 'tk-h' }, emblem(id, 'xl'), h('div', null, h('h3', null, companyName(s, id)), h('p', null, `${c.size} wells · `, h('b', null, money(p)), ' per share · pays ', h('b', null, money(dividend(s, id))), ' per share each turn')),
          h('div', { class: 'tk-cash' }, h('small', null, 'Your cash'), h('b', null, money(me.cash)))),
        segmented<'buy' | 'sell'>('Buy or sell', [{ v: 'buy', label: 'Buy' }, { v: 'sell', label: 'Sell', disabled: own === 0 }], mode, (v) => { mode = v; count = 0; draw(); }),
        max > 0
          ? h('div', { class: 'amount' }, st.el, slider, h('div', { class: 'quick' }, quick.map((n) => button(n === max ? `Max ${num(n)}` : num(n), () => { st.set(n); refresh(n); }, { small: true }))))
          : h('p', { class: 'why' }, mode === 'buy' ? whyNoBuy(s, id) : 'You own no shares of this company.'),
        live,
        h('footer', { class: 'row end' }, button('Back to the field', () => m.close(), { key: 'Esc' }), go)),
    );
    refresh(count);
  };
  draw();
  return m;
}

/* ---------- founding ---------- */

export function foundingDialog(s: GameState, l: Lesson | null, pick: (id: CompanyId) => void): Modal {
  const ids = s.pendingFounding!.availableCompanyIds;
  const size = Math.max(2, s.pendingFounding!.connectedCoords.length);
  const me = activePlayer(s);
  const bonus = tryApply(s, { type: 'CHOOSE_FOUNDED_COMPANY', companyId: ids[0]! });
  const free = 'state' in bonus ? (activePlayer(bonus.state).shares[ids[0]!] ?? 0) - (me.shares[ids[0]!] ?? 0) : 0;
  const m = modal({ title: 'You struck oil. Found a company!', cls: 'wide', closable: false }, lessonBox(l),
    h('p', null, 'Choose a company. As its founder you receive ', h('b', null, `${num(free)} free shares`), '.'),
    h('div', { class: 'cards' }, defs(s).filter((d) => ids.includes(d.id)).map((d, i) =>
      h('button', { type: 'button', class: 'card', style: `--c:${livery(d.id).main};--d:${livery(d.id).dark}`, autofocus: i === 0, onclick: () => { m.close(); pick(d.id); } },
        emblem(d.id, 'xl', d.letter), h('b', null, d.name),
        h('dl', null, h('dt', null, 'Share price'), h('dd', null, money(priceAt(s, d.id, size))), h('dt', null, 'Per extra well'), h('dd', null, `+${money(priceAt(s, d.id, size + 1) - priceAt(s, d.id, size))}`), h('dt', null, 'Dividend'), h('dd', null, money(dividendAt(s, d.id, size)))),
        (me.shares[d.id] ?? 0) > 0 && h('em', null, `You kept ${num(me.shares[d.id]!)} old shares`)))));
  return m;
}

/* ---------- mergers ---------- */

export function survivorDialog(s: GameState, pick: (id: CompanyId) => void): Modal {
  const me = activePlayer(s);
  const m = modal({ title: 'Equal strength: who survives?', closable: false }, h('p', null, 'These companies are equally strong. The one you pick stays on the field and absorbs the other.'),
    h('div', { class: 'cards two' }, survivorOptions(s).map((id) =>
      h('button', { type: 'button', class: 'card', style: `--c:${livery(id).main};--d:${livery(id).dark}`, onclick: () => { m.close(); pick(id); } }, emblem(id, 'xl'), h('b', null, companyName(s, id)), h('dl', null, h('dt', null, 'Wells'), h('dd', null, s.companies[id]!.size), h('dt', null, 'Share price'), h('dd', null, money(price(s, id))), h('dt', null, 'You own'), h('dd', null, num(me.shares[id] ?? 0)))))));
  return m;
}

export function mergerReport(s: GameState, r: MergerReport): Promise<void> {
  return new Promise((resolve) => {
    const nm = (i: CompanyId): string => companyName(s, i);
    const rows = r.rows.map((x, i) => ({ ...x, p: s.players[i]! })).sort((a, b) => b.shares - a.shares);
    const paid = rows.some((x) => x.bonus > 0);
    const m = modal({ title: 'Merger', cls: 'merger', onclose: resolve },
      h('div', { class: 'clash' }, h('div', { class: 'loser' }, emblem(r.defunct, 'xxl'), h('b', null, nm(r.defunct))), h('span', null, 'becomes a subsidiary of'), h('div', { class: 'winner' }, emblem(r.survivor, 'xxl'), h('b', null, nm(r.survivor)))),
      h('p', { class: 'center' }, paid ? `The largest owners of ${nm(r.defunct)} receive a bonus.` : `Nobody owned ${nm(r.defunct)}, so no bonus is paid.`),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Baron'), h('th', null, 'Shares held'), h('th', null, 'Bonus awarded'))),
        h('tbody', null, rows.map((x, i) => h('tr', { class: x.bonus > 0 ? 'win' : '', style: `animation-delay:${0.25 + i * 0.16}s` }, h('td', null, playerHat(s, x.p), x.p.name), h('td', null, num(x.shares)), h('td', null, x.bonus > 0 ? money(x.bonus) : '–'))))),
      h('footer', { class: 'row end' }, button('Continue', () => m.close(), { primary: true, key: 'Enter' })));
    if (paid) setTimeout(() => sfx.cashChime(), 450);
  });
}

export function disposeDialog(s: GameState, l: Lesson | null, done: (c: { sell: number; trade: number; hold: number }) => void): Modal {
  const pm = s.pendingMerger!;
  const old = pm.currentDefunctCompanyId!;
  const win = pm.survivingCompanyId!;
  const who = decider(s);
  const own = who.shares[old] ?? 0;
  const oldPrice = pm.preMergerPrices[old] ?? price(s, old);
  const newPrice = survivorPriceAfter(s);
  const cap = maxTrade(s);
  let sell = 0;
  let trade = 0;
  const nm = (i: CompanyId): string => companyName(s, i);
  const keep = (): number => own - sell - trade;
  const out = { keep: h('b', null, ''), keepTxt: h('small', null, ''), sellTxt: h('small', null, ''), tradeTxt: h('small', null, '') };
  const sSell = stepper(0, own, (n) => { sell = n; if (sell + trade > own) { trade = Math.floor((own - sell) / 2) * 2; sTrade.set(trade); } draw(); }, 'Shares to sell');
  const sTrade = stepper(0, cap, (n) => { trade = n; if (sell + trade > own) { sell = own - trade; sSell.set(sell); } draw(); }, 'Shares to trade', 2);
  const draw = (): void => {
    out.keep.textContent = num(keep());
    out.keepTxt.textContent = keep() ? 'Worth nothing until the company is founded again.' : 'None kept.';
    out.sellTxt.textContent = `You receive ${money(sell * oldPrice)}`;
    out.tradeTxt.textContent = trade ? `You receive ${num(trade / 2)} ${trade === 2 ? 'share' : 'shares'}, worth ${money((trade / 2) * newPrice)}` : `2 old shares become 1 share of ${nm(win)}`;
  };
  const set = (a: number, b: number): void => {
    sell = a;
    trade = b;
    sSell.set(a);
    sTrade.set(b);
    draw();
  };
  const better = newPrice > 2 * oldPrice ? `Trading pays: one share of ${nm(win)} will be worth ${money(newPrice)}, more than two old shares (${money(2 * oldPrice)}).` : newPrice === 2 * oldPrice ? 'Selling and trading are worth the same today. A traded share can still grow.' : `Selling brings more today: two old shares are ${money(2 * oldPrice)}, one share of ${nm(win)} will be ${money(newPrice)}.`;
  const m = modal({ title: who.name === 'You' ? 'Your old shares' : `${who.name}: your old shares`, cls: 'dispose', closable: false }, lessonBox(l),
    h('div', { class: 'dp-h' }, emblem(old, 'xl'), h('p', null, h('b', null, nm(old)), ' is gone. You own ', h('b', null, `${num(own)} ${own === 1 ? 'share' : 'shares'}`), ' of it. What do you want to do with them?')),
    settings.hints && h('p', { class: 'advice' }, better),
    h('div', { class: 'dp' },
      h('div', { class: 'dp-r' }, h('div', null, h('b', null, 'Sell'), out.sellTxt), sSell.el, button('Sell the rest', () => set(own - trade, trade), { small: true })),
      h('div', { class: 'dp-r' }, h('div', null, h('b', null, 'Trade 2 for 1'), out.tradeTxt), sTrade.el, button('Trade the rest', () => set(sell, Math.min(cap, Math.floor((own - sell) / 2) * 2)), { small: true, disabled: cap === 0 })),
      cap < Math.floor(own / 2) * 2 && h('p', { class: 'why' }, cap === 0 ? `${nm(win)} has no free shares, so you cannot trade.` : `${nm(win)} has only ${num(cap / 2)} free shares, so you can trade at most ${num(cap)}.`),
      h('div', { class: 'dp-r' }, h('div', null, h('b', null, 'Keep'), out.keepTxt), out.keep, button('Keep all', () => set(0, 0), { small: true }))),
    h('footer', { class: 'row end' }, button('Sell all', () => set(own, 0), {}), button('Trade all', () => set(0, cap), { disabled: cap === 0 }), button('Confirm', () => {
      const c = { sell, trade, hold: keep() };
      const r = tryApply(s, { type: 'DISPOSE_MERGER_SHARES', choices: c });
      if ('error' in r) {
        sfx.refuse();
        toast('This split is not possible. Trade an even number of shares, and use exactly the shares you own.', 'warn');
        return;
      }
      m.close();
      done(c);
    }, { primary: true })));
  if (newPrice > 2 * oldPrice && cap) set(own - cap, cap);
  else set(own, 0);
  return m;
}

/* ---------- passing the seat ---------- */

export function handover(s: GameState, p: PlayerState, ok: () => void): Modal {
  const m = modal({ title: 'Next player', cls: 'narrow handover', closable: false }, playerHat(s, p, 'xxl'), h('h3', null, p.name), h('p', null, s.phase === 'dispose_merger_shares' ? `${p.name} has to decide about shares in a merged company.` : `It is ${p.name}’s turn. The chits stay hidden until ${p.name} is ready.`),
    h('footer', { class: 'row center' }, button(`I am ${p.name}`, () => { m.close(); ok(); }, { primary: true, key: 'Space' })));
  return m;
}
export { def };
