import { glyph, emblemSvg, hatSvg } from '../art/emblems';
import { livery, seatColor } from '../art/palette';
import { KIND_COLOR, kindSvg } from '../art/textures';
import type { GameState, MoveKind, PlayerState } from '../game/rules';

type Child = Node | string | number | null | undefined | false | Child[];
type Props = { class?: string; html?: string; style?: string; data?: Record<string, string>; [k: string]: unknown };

/** Small element builder: `on…` props become listeners, the rest attributes or properties. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'data') Object.assign(el.dataset, v as Record<string, string>);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'value' || k === 'checked' || k === 'disabled') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (c: Child): void => {
    if (Array.isArray(c)) c.forEach(add);
    else if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  };
  kids.forEach(add);
  return el;
}

const icon = (svg: string, cls: string, title?: string): HTMLElement => h('span', { class: `ico ${cls}`, html: svg, title, 'aria-hidden': title ? undefined : 'true' });
export const emblem = (id: string, cls = '', letter?: string): HTMLElement => icon(emblemSvg(id, 84, letter), `emblem ${cls}`);
export const hat = (seat: number, cls = '', title?: string): HTMLElement => icon(hatSvg(seat, seatColor(seat)), `hat ${cls}`, title);
export const kindIcon = (k: MoveKind, color = KIND_COLOR[k]): HTMLElement => icon(kindSvg(k, color), 'kind');
export const flag = (id: string): HTMLElement =>
  icon(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${glyph(id, livery(id).ink, livery(id).main)}</svg>`, 'flag');

export const seatOf = (s: GameState, id: string): number => s.players.findIndex((p) => p.id === id);
export const playerHat = (s: GameState, p: PlayerState, cls = '', title?: string): HTMLElement => hat(seatOf(s, p.id), cls, title);

export interface ButtonOpts {
  key?: string;
  primary?: boolean;
  small?: boolean;
  disabled?: boolean;
  title?: string;
  cls?: string;
  id?: string;
}
export function button(label: Child, onclick: () => void, o: ButtonOpts = {}): HTMLButtonElement {
  return h(
    'button',
    {
      type: 'button',
      id: o.id,
      class: `btn ${o.primary ? 'primary' : ''} ${o.small ? 'small' : ''} ${o.cls ?? ''}`,
      onclick,
      disabled: o.disabled,
      title: o.title,
    },
    h('span', { class: 'btn-label' }, label),
    o.key && h('kbd', null, o.key),
  );
}

export function segmented<T extends string>(name: string, options: { v: T; label: Child; title?: string; disabled?: boolean }[], value: T, onpick: (v: T) => void): HTMLElement {
  return h(
    'div',
    { class: 'seg', role: 'radiogroup', 'aria-label': name },
    options.map((o) =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          'aria-checked': String(o.v === value),
          class: o.v === value ? 'on' : '',
          title: o.title,
          disabled: o.disabled,
          onclick: (e: Event) => {
            const b = e.currentTarget as HTMLElement;
            b.parentElement!.querySelectorAll('button').forEach((x) => {
              x.classList.toggle('on', x === b);
              x.setAttribute('aria-checked', String(x === b));
            });
            onpick(o.v);
          },
        },
        o.label,
      ),
    ),
  );
}

/** Icons for controls, drawn for this game. */
const G: Record<string, string> = {
  menu: '<path d="M5 9h22M5 16h22M5 23h22"/>',
  sound: '<path d="M5 12v8h5l7 6V6l-7 6zM21 11q4 5 0 10M25 8q7 8 0 16"/>',
  mute: '<path d="M5 12v8h5l7 6V6l-7 6zM22 12l7 8M29 12l-7 8"/>',
  help: '<path d="M11 12q0-6 5.500-6T22 11q0 3-3 4.500T16 20M16 25.500v.5"/>',
  chart: '<path d="M5 27h22M8 27V16M14.500 27V7M21 27V12"/>',
  log: '<path d="M8 5h16v22H8zM12 11h8M12 16h8M12 21h5"/>',
  eye: '<path d="M3 16q13-17 26 0-13 17-26 0z"/><circle cx="16" cy="16" r="4"/>',
  skip: '<path d="M6 8l9 8-9 8zM17 8l9 8-9 8z"/>',
};
export const glyphIcon = (n: keyof typeof G | string): HTMLElement =>
  icon(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${G[n]}</svg>`, 'g');

/* ---------- dialogs ---------- */

export interface Modal {
  el: HTMLElement;
  close(): void;
}
interface ModalOpts {
  title: string;
  cls?: string;
  closable?: boolean;
  onclose?: () => void;
  /** Dialog stays anchored to the side so the board remains visible. */
  see?: boolean;
}
const stack: { close(): void; closable: boolean; el: HTMLElement }[] = [];
export const modalOpen = (): boolean => stack.length > 0;
export const topModal = (): { close(): void; closable: boolean; el: HTMLElement } | undefined => stack[stack.length - 1];
export const closeAllModals = (): void => [...stack].reverse().forEach((m) => m.close());

export function modal(o: ModalOpts, ...body: Child[]): Modal {
  const back = document.activeElement as HTMLElement | null;
  const closable = o.closable !== false;
  let open = true;
  const close = (): void => {
    if (!open) return;
    open = false;
    const i = stack.findIndex((m) => m.el === veil);
    if (i >= 0) stack.splice(i, 1);
    veil.remove();
    if (back?.isConnected) back.focus({ preventScroll: true });
    o.onclose?.();
  };
  const head = h(
    'header',
    { class: 'dlg-head' },
    h('h2', { id: `t${stack.length}` }, o.title),
    closable && h('button', { type: 'button', class: 'x', 'aria-label': 'Close', onclick: close }, '×'),
  );
  const dlg = h('div', { class: `dlg paper ${o.cls ?? ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `t${stack.length}`, tabindex: '-1' }, head, h('div', { class: 'dlg-body' }, ...body));
  const veil = h('div', { class: `veil ${o.see ? 'see' : ''}` }, dlg);
  if (closable) veil.addEventListener('pointerdown', (e) => e.target === veil && close());
  veil.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...dlg.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select,[tabindex="0"]')].filter((x) => x.offsetParent);
    if (!f.length) return;
    const a = document.activeElement;
    if (e.shiftKey && (a === f[0] || a === dlg)) {
      f[f.length - 1]!.focus();
      e.preventDefault();
    } else if (!e.shiftKey && a === f[f.length - 1]) {
      f[0]!.focus();
      e.preventDefault();
    }
  });
  document.getElementById('dialogs')!.append(veil);
  stack.push({ close, closable, el: veil });
  (dlg.querySelector<HTMLElement>('[autofocus]') ?? dlg.querySelector<HTMLElement>('.btn.primary:not(:disabled)') ?? dlg).focus({ preventScroll: true });
  return { el: dlg, close };
}

export function confirmBox(title: string, text: string, yes: string, onyes: () => void): void {
  const m = modal({ title, cls: 'narrow' }, h('p', null, text), h('footer', { class: 'row end' }, button('Cancel', () => m.close()), button(yes, () => { m.close(); onyes(); }, { primary: true })));
}

let toastTimer = 0;
export function toast(text: string, tone: 'info' | 'warn' = 'info'): void {
  const t = document.getElementById('toast')!;
  t.textContent = text;
  t.className = `show ${tone}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = ''), 1800 + text.length * 45);
}
