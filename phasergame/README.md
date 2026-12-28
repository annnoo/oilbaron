# Oil Baron (Phaser)

A remake of Al Funk's 1992 Windows game with new art, sound and guidance. The rules live in `src/engine`.

```sh
npm install
npm run dev        # http://localhost:5174
npm test
npm run build      # result in dist/, try it with: npm run preview
```

The rules are those of the original 1.2; `../docs/parity.md` compares them one by one.

- `src/game`: session flow, move forecasts, first-game lessons, settings. `rules.ts` is the only place that talks to the engine.
- `src/scenes`, `src/art`: the Phaser field and title panorama. All drawings are SVG or canvas code in this repo.
- `src/ui`: panels and dialogs (HTML over the canvas).
- `src/assets/audio.ts`: synthesised sound, no audio files.
- `scripts/playthrough.mjs`: plays a full game in headless Chromium and takes screenshots.

## Credits and licences

Alfa Slab One (© The Alfa Slab One Project Authors) and Zilla Slab (© The Mozilla Foundation) are used under the
SIL Open Font License 1.1. They come from the npm packages `@fontsource/alfa-slab-one` and `@fontsource/zilla-slab`;
the licence texts are copied to `public/licences/`. No other third-party asset is used.

`public/classic_assets/` holds bitmaps from the original program. This version does not use them.
