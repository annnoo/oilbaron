import type Phaser from 'phaser';
import { soundEffects as sfx } from '../assets/audio';
import { SAVE_FORMAT_VERSION, SAVE_SLOT_PREFIX, deleteLocalStorageSaveSlot, listLocalStorageSaveSlots, loadFromLocalStorage, saveToLocalStorage } from '../engine/persistence';
import { defaultConfig, endReason, joinNames, money, newGame, rankOf, ranking, worth, type GameConfig, type GameState, type PlayerInit } from '../game/rules';
import { Session, type LogEntry, type SessionExtras } from '../game/session';
import { onSettings, readJson, setSetting, settings, writeJson, type Settings, type Speed } from '../game/settings';
import { rivalScript, tutorialGame } from '../game/tutorial';
import type { BoardScene } from '../scenes/BoardScene';
import { button, closeAllModals, confirmBox, h, modal, modalOpen, playerHat, segmented, toast, topModal } from './dom';
import { GameScreen, type GameOptions } from './game';
import { helpDialog } from './help';
import { newGameDialog, optionsShown, type Setup } from './newgame';
import { companyInfo, warRoom, wealthChart } from './stats';

const AUTO = 'autosave';
/** Setups from before the rules were corrected hold values the original does not allow, so they have their own key. */
const SETUP = 'oilbaron_setup_2';
const extraKey = (slot: string): string => `oilbaron_extra_${slot}`;
interface Extra {
  session: SessionExtras;
  hide: boolean;
  setup: Setup | null;
}

/** Owns the screens: title, playing screen and final ranking, plus the menu dialogs. */
export class App {
  private ui = document.getElementById('ui')!;
  private screen: GameScreen | null = null;
  private setup: Setup | null = readJson<Setup>(SETUP);
  private overlay: HTMLElement | null = null;

  constructor(private game: Phaser.Game) {
    addEventListener('keydown', (e) => this.key(e));
    addEventListener('pointerdown', () => this.screen && sfx.ambience(true));
    document.addEventListener('click', (e) => (e.target as HTMLElement).closest?.('button') && sfx.click(), true);
    onSettings(() => {
      this.motion();
      this.screen?.render();
    });
    this.motion();
    this.title();
  }
  private motion(): void {
    document.documentElement.classList.toggle('calm', settings.motion === 'reduced');
  }

  /* ---------- title ---------- */

  title(): void {
    this.leave();
    this.game.scene.stop('BoardScene');
    this.game.scene.start('TitleScene', {});
    const auto = this.readSlot(AUTO);
    const veteran = readJson<boolean>('oilbaron_taught') || this.setup !== null;
    const b = (label: string, sub: string, f: () => void, primary = false): HTMLElement => button(h('span', null, h('b', null, label), h('small', null, sub)), f, { primary, cls: 'menu-b' });
    this.mount(
      h('main', { class: 'title' },
        h('div', { class: 'logo' }, h('div', { class: 'logo-top' }, 'Anno 1910'), h('h1', null, h('span', null, 'Oil'), h('span', null, 'Baron')), h('p', null, 'Drill wells. Found companies. Own the field.')),
        h('nav', { class: 'menu' },
          auto ? b('Continue', `${auto.state.players.map((p) => p.name).join(', ')}`, () => this.resume(auto), true) : null,
          b('First game', 'Learn by playing, about ten minutes', () => this.startTutorial(), !auto && !veteran),
          b('New game', 'Choose barons and options', () => this.newGame(), !auto && veteran),
          b('Load game', 'Open a saved game', () => this.saves('load')),
          h('div', { class: 'row' }, button('Rules', () => helpDialog(null), { key: 'H' }), button('Settings', () => this.settings()))),
        h('footer', null, 'A remake of the 1992 game by Al Funk')),
    );
  }

  private mount(el: HTMLElement): void {
    closeAllModals();
    this.overlay?.remove();
    this.overlay = el;
    this.ui.prepend(el);
    el.querySelector<HTMLElement>('.btn.primary')?.focus({ preventScroll: true });
  }
  private leave(): void {
    closeAllModals();
    this.screen?.destroy();
    this.screen = null;
    sfx.ambience(false);
    document.getElementById('tip')!.className = '';
    document.querySelector('.popup')?.remove();
  }

  /* ---------- starting games ---------- */

  newGame(): void {
    newGameDialog(this.setup, (setup) => {
      this.setup = setup;
      writeJson(SETUP, setup);
      this.again();
    });
  }
  /** New game with the same barons and options. */
  again(): void {
    if (!this.setup) return this.newGame();
    const { config, players, hide } = this.setup;
    const humans = players.filter((p) => p.kind === 'human').length;
    const list: PlayerInit[] = players.filter((p) => p.kind !== 'none').map((p, i) => ({ id: `p${i + 1}`, name: humans > 1 && p.name.trim().toLowerCase() === 'you' ? `Player ${i + 1}` : p.name.trim(), isAi: p.kind !== 'human', aiDifficulty: p.kind === 'human' ? undefined : (p.kind as 'dumb' | 'smart') }));
    void this.play(newGame(config, list), { hideAfterPlacement: hide });
  }
  startTutorial(): void {
    void this.play(tutorialGame(defaultConfig(), 'You'), { tutorial: true, hideAfterPlacement: false });
  }
  private resume(x: { state: GameState; extra: Extra | null }): void {
    if (x.extra?.setup) this.setup = x.extra.setup;
    void this.play(x.state, { hideAfterPlacement: x.extra?.hide ?? false }, x.extra?.session ?? null);
  }

  private async play(state: GameState, opts: GameOptions, extras: SessionExtras | null = null): Promise<void> {
    this.leave();
    this.game.scene.stop('TitleScene');
    this.game.scene.start('BoardScene');
    await new Promise((r) => setTimeout(r, 60));
    const board = this.game.scene.getScene('BoardScene') as BoardScene;
    const screen = new GameScreen(board, {
      menu: () => this.pause(),
      help: () => helpDialog(state),
      over: () => undefined,
      autosave: (ses) => this.write(AUTO, ses, screen),
    }, opts);
    this.screen = screen;
    this.mount(screen.el);
    const session = new Session(state, {
      present: (st) => screen.present(st),
      thinking: (p, a) => screen.thinking(p, a),
      prompt: () => screen.prompt(),
      over: () => this.over(session),
    }, extras);
    if (opts.tutorial) session.script = rivalScript;
    await screen.start(session);
    sfx.ambience(true);
  }

  /* ---------- final ranking ---------- */

  private over(ses: Session): void {
    const s = ses.state;
    deleteLocalStorageSaveSlot(AUTO);
    writeJson('oilbaron_taught', true);
    setTimeout(() => {
      if (ses.closed) return;
      const m = modal({ title: 'The game is over', cls: 'narrow', closable: false },
        h('p', null, endReason(ses.state)), h('p', null, 'The final accounts are being drawn up.'),
        h('footer', { class: 'row end' }, button('See the final ranking', () => { m.close(); this.ranking(s, ses.worths, ses.log); }, { primary: true })));
    }, settings.motion === 'full' ? 900 : 0);
  }

  private ranking(s: GameState, worths: number[][], log: LogEntry[]): void {
    this.leave();
    this.game.scene.stop('BoardScene');
    this.game.scene.start('TitleScene', { victory: true });
    sfx.victoryFanfare();
    const list = ranking(s);
    const top = worth(s, list[0]!);
    const count = (id: string, kind: LogEntry['kind']): number => log.filter((e) => e.playerId === id && e.kind === kind).length;
    const rank = (i: number): number => rankOf(s, list[i]!.id);
    const winner = list[0]!;
    const tied = list.filter((_, i) => rank(i) === 1);
    this.mount(
      h('main', { class: 'finale' }, h('section', { class: 'paper sheet' },
        h('header', null, playerHat(s, winner, 'xxl'), h('div', null, h('small', null, tied.length > 1 ? 'Equally rich' : 'The richest baron of the field'), h('h1', null, tied.length > 1 ? `${joinNames(tied.map((p) => p.name))} win` : winner.name === 'You' ? 'You win!' : `${winner.name} wins`))),
        h('div', { class: 'fin' },
          h('table', { class: 'tbl final' }, h('thead', null, h('tr', null, ['Rank', 'Name', 'Wealth', 'Founded', 'Bonuses'].map((t) => h('th', null, t)))),
            h('tbody', null, list.map((p, i) => h('tr', { class: rank(i) === 1 ? 'win' : '', style: `animation-delay:${0.3 + (list.length - i) * 0.25}s` }, h('td', null, h('span', { class: `rank r${rank(i)}` }, rank(i))), h('td', null, playerHat(s, p), p.name), h('td', null, h('b', null, money(worth(s, p))), h('div', { class: 'bar', style: `--w:${(100 * worth(s, p)) / Math.max(1, top)}%` }, h('i', null))), h('td', null, count(p.id, 'found')), h('td', null, count(p.id, 'bonus')))))),
          h('div', null, h('h3', null, 'Wealth over the game'), wealthChart(s, worths))),
        h('footer', { class: 'row end' }, button('Main menu', () => this.title()), button('New game', () => this.newGame()), button('Play again', () => this.again(), { primary: true })))),
    );
  }

  /* ---------- menu ---------- */

  pause(): void {
    const sc = this.screen;
    if (!sc) return;
    const ses = sc.session;
    const quit = (title: string, f: () => void): void => confirmBox(title, 'The current game ends. Your last turn stays available under Continue until you start another game.', 'End this game', f);
    const m = modal({ title: 'Menu', cls: 'pause' },
      h('div', { class: 'pmenu' },
        button('Back to the game', () => m.close(), { primary: true, key: 'Esc' }),
        button('Save game', () => this.saves('save')),
        button('Load game', () => this.saves('load')),
        button('New game, same options', () => quit('Start again with the same options?', () => this.again()), { disabled: !this.setup }),
        button('New game, new options', () => this.newGame()),
        button('Options of this game', () => optionsShown(ses.state.config, sc.hide)),
        button('Barons: human or computer', () => this.seats()),
        button('War room', () => warRoom(ses), { key: 'W' }),
        button('Company statistics', () => companyInfo(ses.state), { key: 'C' }),
        button('Rules and help', () => helpDialog(ses.state), { key: 'H' }),
        button('Settings', () => this.settings()),
        button('Play the first game again', () => quit('Play the lessons again?', () => this.startTutorial())),
        button('Leave to main menu', () => quit('Leave this game?', () => this.title()))));
  }

  private seats(): void {
    const sc = this.screen!;
    const ses = sc.session;
    const body = h('div', null);
    const draw = (): void => {
      const s = ses.state;
      const blanks = Boolean(s.config.allowBlanks);
      body.replaceChildren(h('p', null, 'Let the computer take over a seat, or take over a computer’s seat yourself.'), h('ul', { class: 'seats' }, s.players.map((p, i) => {
        const now = i === s.activePlayerIndex;
        const wait = ses.isSwitching(i);
        const no = wait ? 'Changes after this turn.' : !p.isAi && blanks ? 'Not possible while blank chits are in the game.' : !p.isAi && !(now && s.phase === 'place_tile') ? 'Only on their own turn, before a chit is placed.' : !p.isAi && ses.humans === 1 ? 'You are the last human. The computer would play alone.' : '';
        return h('li', null, playerHat(s, p), h('b', null, p.name), h('span', null, p.isAi ? 'computer' : 'human'), h('small', null, no), button(p.isAi ? 'Change to human' : 'Change to computer', () => {
          ses.setSeat(i, !p.isAi);
          draw();
          sc.render();
          if (!ses.busy && !p.isAi) { closeAllModals(); void ses.run(); }
        }, { small: true, disabled: wait || (!p.isAi && (blanks || ses.busy || !now || s.phase !== 'place_tile')) }));
      })));
    };
    draw();
    modal({ title: 'Barons' }, body);
  }

  settings(): void {
    const tick = <K extends 'ambience' | 'showDiscarded' | 'hints' | 'mergerWatch'>(k: K, label: string, why: string): HTMLElement =>
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: settings[k], onchange: (e: Event) => { setSetting(k, (e.target as HTMLInputElement).checked as Settings[K]); if (k === 'ambience') sfx.ambience(settings.ambience && this.screen !== null); } }), h('span', null, h('b', null, label), h('small', null, why)));
    const sc = this.screen;
    modal({ title: 'Settings' }, h('div', { class: 'sets' },
      h('div', { class: 'set' }, h('b', null, 'Computer turns'), segmented<Speed>('Speed', [{ v: 'slow', label: 'Slow' }, { v: 'normal', label: 'Normal' }, { v: 'fast', label: 'Fast' }, { v: 'instant', label: 'Instant' }], settings.speed, (v) => setSetting('speed', v))),
      h('div', { class: 'set' }, h('b', null, 'Sound'), segmented<'on' | 'off'>('Sound', [{ v: 'on', label: 'On' }, { v: 'off', label: 'Muted' }], settings.muted ? 'off' : 'on', (v) => setSetting('muted', v === 'off')), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: String(settings.volume), 'aria-label': 'Volume', oninput: (e: Event) => setSetting('volume', Number((e.target as HTMLInputElement).value)), onchange: () => sfx.cashChime() })),
      h('div', { class: 'set' }, h('b', null, 'Movement'), segmented<'full' | 'reduced'>('Movement', [{ v: 'full', label: 'Full' }, { v: 'reduced', label: 'Reduced' }], settings.motion, (v) => setSetting('motion', v))),
      tick('ambience', 'Prairie wind', 'Quiet background sound while playing'),
      tick('hints', 'Advice', 'Suggestions while you place, trade and merge'),
      tick('mergerWatch', 'Mark merger squares', 'Show squares where one chit would merge companies'),
      tick('showDiscarded', 'Show discarded chits', 'Mark squares whose chit has left the game with an X'),
      sc && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: sc.hide, onchange: (e: Event) => (sc.hide = (e.target as HTMLInputElement).checked) }), h('span', null, h('b', null, 'Hide chits after placing'), h('small', null, 'For several people at one screen')))));
  }

  /* ---------- saving and loading ---------- */

  private write(slot: string, ses: Session, sc: GameScreen): boolean {
    const ok = saveToLocalStorage(ses.state, slot);
    if (ok) writeJson(extraKey(slot), { session: ses.extras(), hide: sc.hide, setup: this.setup } satisfies Extra);
    return ok;
  }
  /** Saves from before the rules were corrected cannot be continued. */
  private outdated(slot: string): boolean {
    return readJson<{ version?: number }>(SAVE_SLOT_PREFIX + slot)?.version !== SAVE_FORMAT_VERSION;
  }
  private readSlot(slot: string): { state: GameState; extra: Extra | null } | null {
    if (this.outdated(slot)) return null;
    const state = loadFromLocalStorage(slot);
    return state && state.phase !== 'game_over' ? { state, extra: readJson<Extra>(extraKey(slot)) } : null;
  }

  saves(mode: 'save' | 'load'): void {
    const body = h('div', null);
    const m = modal({ title: mode === 'save' ? 'Save game' : 'Load game' }, body);
    const store = (name: string): void => {
      const sc = this.screen!;
      if (this.write(name, sc.session, sc)) {
        toast(`Saved as “${name}”.`);
        m.close();
      } else toast('Saving did not work. Your browser may be blocking storage.', 'warn');
    };
    const draw = (): void => {
      const slots = listLocalStorageSaveSlots().filter((x) => mode === 'load' || x.slot !== AUTO);
      const input = h('input', { type: 'text', maxlength: 28, value: `Game of ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`, 'aria-label': 'Name of the saved game', autofocus: true });
      const save = (): void => {
        const name = input.value.trim();
        if (!name) return toast('Give the game a name first.', 'warn');
        if (slots.some((x) => x.slot === name)) confirmBox('Overwrite?', `There already is a saved game called “${name}”.`, 'Overwrite', () => store(name));
        else store(name);
      };
      body.replaceChildren(
        mode === 'save' ? h('form', { class: 'row saver', onsubmit: (e: Event) => { e.preventDefault(); save(); } }, input, button('Save', save, { primary: true })) : '',
        mode === 'load' && slots.some((x) => this.outdated(x.slot))
          ? h('p', { class: 'why' }, 'Games marked “old rules” were saved before this version took over the exact rules of the original. Board, prices and hands no longer fit, so they cannot be continued. You can delete them.')
          : '',
        slots.length
          ? h('ul', { class: 'slots' }, slots.map((x) => h('li', null,
              h('button', { type: 'button', class: 'slot', disabled: mode === 'load' && this.outdated(x.slot), onclick: () => {
                if (mode === 'save') return void (input.value = x.slot);
                const g = this.readSlot(x.slot);
                if (g) this.resume(g);
                else toast('This saved game cannot be opened. The file is damaged.', 'warn');
              } }, h('b', null, x.slot === AUTO ? 'Last turn (automatic)' : x.slot, this.outdated(x.slot) && h('em', { class: 'old' }, 'old rules')), h('small', null, `${x.players.join(', ')} · ${new Date(x.date).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`)),
              button('Delete', () => confirmBox('Delete saved game?', `“${x.slot === AUTO ? 'Last turn (automatic)' : x.slot}” will be gone for good.`, 'Delete', () => { deleteLocalStorageSaveSlot(x.slot); localStorage.removeItem(extraKey(x.slot)); draw(); }), { small: true }))))
          : h('p', { class: 'empty' }, mode === 'load' ? 'There are no saved games yet.' : 'No saved games yet. This will be the first.'));
      if (mode === 'save') input.focus();
    };
    draw();
  }

  /* ---------- keys and size ---------- */

  private key(e: KeyboardEvent): void {
    const el = e.target as HTMLElement;
    const typing = el instanceof HTMLInputElement && el.type !== 'checkbox';
    if (e.key === 'Escape') {
      const pop = document.querySelector('.popup');
      if (pop) pop.remove();
      else if (modalOpen()) topModal()!.closable && topModal()!.close();
      else this.pause();
      e.preventDefault();
      return;
    }
    if (typing || e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === 'm') {
      toast(sfx.toggleMute() ? 'Sound off' : 'Sound on');
      return;
    }
    if (modalOpen()) return;
    if (k === 'h' || k === 'f1' || k === '?') {
      helpDialog(this.screen?.session.state ?? null);
      e.preventDefault();
      return;
    }
    if (!this.screen?.session) return;
    // A focused button handles Enter and Space itself, except the chits, where both mean "drill".
    if ((k === 'enter' || k === ' ') && el instanceof HTMLButtonElement && !el.classList.contains('chit')) return;
    if (this.screen.key(e)) e.preventDefault();
  }
  resize(): void {
    this.screen?.layout();
  }
  /** Read by the automated play-through. */
  get state(): GameState | null {
    return this.screen?.session?.state ?? null;
  }
  get waiting(): boolean {
    return Boolean(this.screen?.session && !this.screen.session.busy);
  }
}
export type { GameConfig };
