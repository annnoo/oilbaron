# The new look of the Phaser version

Branch `Anno/oilbaron-look`. It contains the corrected rules engine of `Anno/oilbaron-rules` (see [parity.md](parity.md)).

## Start

```sh
cd phasergame
npm install
npm run dev      # http://localhost:5174
```

## What is new

- **Guidance.** "First game" teaches the game in seven lessons during a normal game against one rival. It can be skipped and replayed. The screen always shows whose turn it is and which step comes next. Choosing a chit shows what it would do: new size, price, bonuses, or why it is blocked.
- **Look.** A 1910 oil field with derricks, pumps, tanks, refineries and head offices that grow with the company. Every company has its own colour and emblem. All drawings are code in this repo.
- **Life.** Animated moves, price changes, takeover banners and sound. Rivals play step by step at four speeds, and Space skips ahead. A log keeps every move.
- **Tension.** Rank and wealth of every baron, the two largest owners of each company, and marks on squares where a merger is one chit away.
- **Complete.** Title, new game with all original options, share market, founding, merger with sell, trade and keep, war room, company statistics, save and load, settings, human or computer seats, final ranking.
- **Original rules.** Discard any chit, dark chits, prices with cents, takeover by share price, dividends at the start of a turn, square names such as `O12`. Saves from before the rule change are listed as "old rules" and cannot be opened.

## How it was checked

`scripts/playthrough.mjs` plays through the real interface in headless Chromium, from the title to the final ranking.

Full games finished after the engine merge, all with 0 console errors:

| Game | Size | Own turns | Mergers where the player held old shares | Turns with only dark chits |
|---|---|---|---|---|
| First game with the lessons | 1280x720 | 67 | 8 | 0 |
| First game with the lessons | 1920x1080 | 68 | 12 | 0 |
| Four barons | 1920x1080 | 42 | 11 | 0 |
| Four barons, second game | 1920x1080 | 42 | 9 | 0 |
| Two people at one screen, 3 chits each | 1280x720 | 174 | 14 | 1 |

Cut short when the owner asked to stop: four barons at normal speed at 1280x720, and two people at 1920x1080. A repeat of the first game at 1280x720 never started.

These games ran while the last small display fixes were still being made. None was played in full on the very last commit. `npm test` (161 tests) and `npm run build` pass on it.

[screenshots/](screenshots/) shows every screen at both sizes (`-720`, `-1080`). Two are missing at 1920x1080: company statistics (caught mid-fade) and the list of old saves. The 720 pictures of the lessons, dark chits, next player, old shares and final ranking are from slightly earlier builds, so the market panel in them is less compact and the hint text beside the chits differs.

## What is still weak

- The game is long: 180 chits. A game against one rival took 67 turns of your own. That is the original's length.
- Rivals often deal in five or more companies per turn. The log sums this up in two lines, which is still a lot to read with six barons.
- A turn of six barons at normal speed takes a while to watch. "Fast", "Instant" and Space help.
- On fields near 26 × 26 the wells are very small on a 720-pixel screen.
- The script plays without a plan, so it says nothing about how hard the rivals are.

## Differences from the original that are choices of presentation

- New games start with you against three computer barons. The original starts with two humans.
- Discarded squares are marked by default. The original has this switched off.
- "Trade all" sells an odd last share instead of losing it. Typing an odd number still loses it, with a warning.

## Notes

- `phasergame/public/classic_assets/` still holds 32 files from the original program. The new version does not use them, but the build copies them. They were there before this branch and are on public `main`.
- No mistake was found in the engine. A computer turn replayed step by step gives exactly the engine's own result, which a test checks.

## Only the owner can judge

- Whether it is fun and whether the lessons are clear to somebody new.
- The sound: it was measured, not heard.
- How smooth it runs on a real graphics card. All tests used slow software rendering.
