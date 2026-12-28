import { onSettings, setSetting, settings } from '../game/settings';

/** All sounds are synthesised with the Web Audio API; there are no sound files. */
type Wave = OscillatorType;
interface Note {
  f: number;
  to?: number;
  t?: number;
  d: number;
  g?: number;
  w?: Wave;
}

/** Brings the quiet interface sounds up to a comfortable level; the compressor holds the loud ones. */
const LOUDNESS = 2.4;

class AudioSynthesizer {
  private ctx: BaseAudioContext | null = null;
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private wind: { stop(): void } | null = null;

  constructor() {
    onSettings(() => this.sync());
  }

  /** Needs a user gesture in most browsers, so it is created lazily. */
  private out(): { c: BaseAudioContext; bus: GainNode } | null {
    if (settings.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext;
      if (!Ctor) return null;
      this.use(new Ctor());
    }
    const c = this.ctx!;
    if (c instanceof AudioContext && c.state === 'suspended') void c.resume().catch(() => undefined);
    return { c, bus: this.bus! };
  }

  /** Render into a given context (used by the level check, which runs offline). */
  use(c: BaseAudioContext): void {
    this.ctx = c;
    this.bus = c.createGain();
    this.bus.gain.value = settings.volume * LOUDNESS;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    this.bus.connect(comp);
    comp.connect(c.destination);
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = n.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = n;
  }

  private sync(): void {
    if (this.bus && this.ctx) this.bus.gain.setTargetAtTime(settings.muted ? 0 : settings.volume * LOUDNESS, this.ctx.currentTime, 0.05);
    if (settings.muted || !settings.ambience) this.ambience(false);
  }

  private notes(list: Note[]): void {
    const o = this.out();
    if (!o) return;
    const t0 = o.c.currentTime + 0.01;
    for (const n of list) {
      const osc = o.c.createOscillator();
      const g = o.c.createGain();
      const t = t0 + (n.t ?? 0);
      osc.type = n.w ?? 'triangle';
      osc.frequency.setValueAtTime(n.f, t);
      if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, t + n.d);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(n.g ?? 0.15, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + n.d);
      osc.connect(g).connect(o.bus);
      osc.start(t);
      osc.stop(t + n.d + 0.02);
    }
  }
  private hiss(t: number, d: number, gain: number, freq: number, type: BiquadFilterType = 'lowpass', to?: number): void {
    const o = this.out();
    if (!o || !this.noise) return;
    const src = o.c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = o.c.createBiquadFilter();
    f.type = type;
    const at = o.c.currentTime + 0.01 + t;
    f.frequency.setValueAtTime(freq, at);
    if (to) f.frequency.exponentialRampToValueAtTime(to, at + d);
    const g = o.c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.03, d / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, at + d);
    src.connect(f).connect(g).connect(o.bus);
    src.start(at);
    src.stop(at + d + 0.02);
  }

  isMuted(): boolean {
    return settings.muted;
  }
  setMuted(m: boolean): void {
    setSetting('muted', m);
  }
  toggleMute(): boolean {
    this.setMuted(!settings.muted);
    return settings.muted;
  }

  click(): void {
    this.notes([{ f: 520, to: 240, d: 0.05, g: 0.1, w: 'square' }]);
  }
  select(): void {
    this.notes([{ f: 330, to: 440, d: 0.07, g: 0.1 }]);
  }
  refuse(): void {
    this.notes([
      { f: 150, to: 110, d: 0.13, g: 0.16, w: 'square' },
      { f: 130, to: 90, t: 0.13, d: 0.16, g: 0.14, w: 'square' },
    ]);
  }
  /** A heavy timber structure hits the ground. */
  thud(): void {
    this.notes([{ f: 130, to: 38, d: 0.3, g: 0.55, w: 'sine' }]);
    this.hiss(0, 0.16, 0.4, 900, 'lowpass', 160);
    this.hiss(0.09, 0.1, 0.12, 2400, 'bandpass');
  }
  tick(i = 0): void {
    this.notes([{ f: 392 * 2 ** (Math.min(i, 14) / 12), d: 0.09, g: 0.1 }]);
  }
  priceUp(): void {
    this.notes([
      { f: 660, d: 0.08, g: 0.09 },
      { f: 880, t: 0.08, d: 0.14, g: 0.09 },
    ]);
  }
  /** Oil strike: rumble, then a rising brass figure. */
  foundCompany(): void {
    this.hiss(0, 0.9, 0.24, 200, 'lowpass', 1500);
    const f = [392, 523.25, 659.25, 783.99];
    this.notes(f.flatMap((x, i) => [
      { f: x, t: 0.12 + i * 0.1, d: 0.2 + (i === 3 ? 0.45 : 0), g: 0.13, w: 'sawtooth' as Wave },
      { f: x / 2, t: 0.12 + i * 0.1, d: 0.2 + (i === 3 ? 0.45 : 0), g: 0.1 },
    ]));
  }
  /** Steam whistle and a hammer blow. */
  mergerAlert(): void {
    const whistle = [466, 554, 698];
    this.notes(whistle.flatMap((f) => [{ f: f * 0.94, to: f, d: 0.7, g: 0.08, w: 'square' as Wave }]));
    this.hiss(0, 0.7, 0.09, 3200, 'bandpass');
    this.notes([{ f: 98, to: 45, t: 0.72, d: 0.45, g: 0.5, w: 'sine' }]);
    this.hiss(0.72, 0.2, 0.3, 700);
  }
  /** Cash register. */
  cashChime(): void {
    this.hiss(0, 0.05, 0.16, 5000, 'highpass');
    this.notes([
      { f: 1318, t: 0.05, d: 0.4, g: 0.12, w: 'sine' },
      { f: 1976, t: 0.05, d: 0.5, g: 0.1, w: 'sine' },
      { f: 2637, t: 0.12, d: 0.4, g: 0.06, w: 'sine' },
    ]);
  }
  coins(): void {
    this.notes([0, 1, 2].map((i) => ({ f: 1700 + i * 330, t: i * 0.06, d: 0.13, g: 0.05, w: 'sine' as Wave })));
  }
  paper(): void {
    this.hiss(0, 0.09, 0.12, 2600, 'bandpass', 5200);
  }
  yourTurn(): void {
    this.notes([
      { f: 587, d: 0.35, g: 0.12, w: 'sine' },
      { f: 880, t: 0.14, d: 0.5, g: 0.12, w: 'sine' },
    ]);
  }
  victoryFanfare(): void {
    const m: [number, number, number][] = [
      [392, 0, 0.16], [523, 0.16, 0.16], [659, 0.32, 0.16], [784, 0.48, 0.32], [659, 0.8, 0.16], [784, 0.96, 0.9],
    ];
    this.notes(m.flatMap(([f, t, d]) => [
      { f, t, d: d + 0.08, g: 0.13, w: 'sawtooth' as Wave },
      { f: f / 2, t, d: d + 0.08, g: 0.12 },
    ]));
    this.notes([262, 330, 392, 523].map((f) => ({ f, t: 0.96, d: 1.5, g: 0.09 })));
  }

  /** Quiet prairie wind with a slow pump beat. */
  ambience(on: boolean): void {
    if (!on || settings.muted || !settings.ambience) {
      this.wind?.stop();
      this.wind = null;
      return;
    }
    if (this.wind) return;
    const o = this.out();
    if (!o || !this.noise) return;
    const src = o.c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = o.c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 340;
    f.Q.value = 0.7;
    const g = o.c.createGain();
    g.gain.value = 0.035;
    const lfo = o.c.createOscillator();
    const lg = o.c.createGain();
    lfo.frequency.value = 0.09;
    lg.gain.value = 0.02;
    lfo.connect(lg).connect(g.gain);
    src.connect(f).connect(g).connect(o.bus);
    src.start();
    lfo.start();
    const beat = setInterval(() => {
      if (document.hidden) return;
      this.notes([{ f: 62, to: 46, d: 0.22, g: 0.05, w: 'sine' }, { f: 84, to: 60, t: 0.75, d: 0.16, g: 0.03, w: 'sine' }]);
    }, 2900);
    this.wind = {
      stop: () => {
        clearInterval(beat);
        src.stop();
        lfo.stop();
      },
    };
  }
}

export const soundEffects = new AudioSynthesizer();
