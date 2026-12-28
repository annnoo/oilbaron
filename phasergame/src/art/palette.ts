/**
 * Presentation colours. Company colours were chosen by searching for the most
 * separable set under normal, protan and deutan vision (worst pair: ΔE 13), and each
 * company also carries an emblem, so colour is never the only cue.
 */
export interface Livery {
  main: string;
  dark: string;
  light: string;
  /** Colour of the emblem drawn on `main`. */
  ink: string;
}
const L = (main: string, dark: string, light: string, ink = '#fff8e6'): Livery => ({ main, dark, light, ink });

const LIVERIES: Record<string, Livery> = {
  imperial: L('#3f6cd4', '#213f86', '#9db8f5'),
  royal: L('#d5358b', '#85174f', '#f3a1cb'),
  american: L('#7d1a17', '#460b0a', '#c96a5d'),
  arabian: L('#8a6d14', '#4f3d07', '#d3b65a'),
  tower: L('#e3905f', '#9a5026', '#f7c8a6', '#3a1d0c'),
  supra: L('#58c0e0', '#21748f', '#b4e6f5', '#0d3440'),
  weemoco: L('#a9da60', '#5a8522', '#d8f2a9', '#22360a'),
  purple: L('#4b2196', '#291058', '#9a78d8'),
};
const SPARE = [L('#6b6b6b', '#3a3a3a', '#bdbdbd'), L('#1f8a70', '#0f4c3d', '#8fd6c4')];

export function livery(id: string): Livery {
  const known = LIVERIES[id];
  if (known) return known;
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SPARE[h % SPARE.length]!;
}

/** Player colours by seat; every seat also has its own hat. */
export const SEAT = ['#a33a1e', '#2478b8', '#a87610', '#6a2cc4', '#1f8f69', '#c02673'];
export const seatColor = (i: number): string => SEAT[i % SEAT.length]!;

export const INK = '#2a1a10';
export const PAPER = '#f3e7cb';
