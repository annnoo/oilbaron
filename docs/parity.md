# Parity with the original Oil Baron 1.2

This document compares the rules engine in `phasergame/src/engine/` with the original `OILBARON.EXE` (Al Funk, v1.2), rule by rule.

## How it was checked

The original ran under Wine 11.6 on a virtual display, with a throwaway prefix. Two methods were used:

- **Recorded games.** 19 computer-only games were played in the original and recorded turn by turn from its memory. They cover 1 to 6 players, Dumb, Smart and mixed, and most options. Our engine replays them. Every price, share count, chit choice of a Smart player, trade, founding, merger and ending is the same, and cash agrees to within one cent. Twelve of these games are committed in `__tests__/fixtures/` and run with `npm test`.
- **Positions set up by hand.** Cases the recorded games never reached were set up in the original's memory and played with the mouse.

Evidence codes used in the tables:

| Code | Meaning |
|---|---|
| **R** | Same result in the recorded games |
| **L** | Seen live in the running original |
| **C** `seg:off` | Read from the machine code. The function is `FUN_seg_off` in `decompile/` |
| **D** | Dialog or menu in `decompile/resources/dialogs.rc` |
| **H** | Help text, `decompile/resources/help_text.txt` |

Status:

- **matches**: the old engine already did this.
- **fixed**: it did not, and now does.
- **unproven**: the evidence is not enough to be sure. The reason is given.

The few other entries say in words what is the case.

`docs/game_rules.md` and `docs/superpowers/` are wrong in many places (see [Errors in the older documents](#errors-in-the-older-documents)) and were not used as evidence.

## Setup

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| Board size | 15 columns × 12 rows. Each can be 12 to 26 | L, C `1070:0002`, H | 10 rows × 12 columns | fixed |
| Square names | Column letter, then row number: `O12` is the bottom right square | L | Row letter, then column number: `C-5` | fixed, as new `formatSquare`/`parseSquare`. `formatCoord` is unchanged because the UI uses it |
| Chits | One per square, drawn at random without repeats | R, C `1008:1e95`, `1008:21eb` | Same | matches |
| Hand size | 7, range 1 to 14. All hands are dealt before the first turn | L, R, C `1070:0002`, `1008:1e95` | 6 | fixed |
| Starting cash | $2,500, at least $250 | L, C `1070:0002` | $6,000 | fixed |
| Number of players | 1 to 6, each None, Human, Dumb or Smart | D `NEW GAME`, R (1 to 6) | 1 to 6 | matches |
| Default players | `Player1` and `Player2`, both human. The rest None | L | One human, one computer | fixed in `setupGame` |
| Turn order | First to last player, then again. Player 1 begins | R, C `1008:38c8` | Same | matches |

## Companies and prices

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| Companies | Eight, in this order: Imperial, Colored Cube, American, Arabian, Pyramid, SupraCo, Weemoco, Purple | L, R, C `1048:10c1`, H | Seven. Purple was an option, off by default | fixed |
| Price groups | High: Imperial, Cube. Medium: American, Arabian, Pyramid. Low: SupraCo, Weemoco, Purple | R, C `1048:10c1`, H | Other groups | fixed |
| Share price at 2 squares | $40 high, $20 medium, $7.50 low | L, R, C `1008:4c3f` | $400, $300, $200 | fixed |
| Price per further square | +$2 high, +$3 medium, +$3.148148 low | R, C `1008:4c3f` | +$100 for all | fixed |
| Price cap | At 45 squares: $126, $149, $142.87 | C `1008:4c3f`, L ($126) | At 41 squares | fixed |
| Dividend per share | High: 3.75% of (40 + 2.33333333 × further squares). Others: 1% of the price | L, R, C `1008:4c3f` | Other rates, rounded to whole dollars | fixed |
| Dividend rounding | None. Only the display is rounded | R | Rounded per share | fixed |

Prices by size:

| Squares | 2 | 3 | 5 | 10 | 20 | 30 | 45 and more |
|---|---|---|---|---|---|---|---|
| Imperial, Cube | 40.00 | 42.00 | 46.00 | 56.00 | 76.00 | 96.00 | 126.00 |
| American, Arabian, Pyramid | 20.00 | 23.00 | 29.00 | 44.00 | 74.00 | 104.00 | 149.00 |
| SupraCo, Weemoco, Purple | 7.50 | 10.65 | 16.94 | 32.69 | 64.17 | 95.65 | 142.87 |

## A turn

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| Order | Dividends, refill the hand, place or discard one chit, then buy and sell freely, then end the turn | R, L, C `1008:38c8` | Place, buy, end. Dividends and refill came at the end | fixed |
| Placing is required | Buying, selling and ending the turn are locked until a chit is placed or discarded: "You must place or discard a piece" | L, C `1008:38c8` | Turn could be skipped without a legal move | fixed |
| Refill | At the start of the owner's next turn, into the same place in the rack | R, L | At the end of the turn | fixed |
| Dividends | Paid to the player whose turn begins, on the shares held then | R, L ($13.26 for 51 shares at $26) | Paid at the end of the player's own turn | fixed |
| Lone chit | Stays as a single square without a company | R, C `1008:1abd` | Same | matches |
| Extending a company | The chit and the single squares **directly next to it** join. Singles further along the chain do not | R, C `1008:1abd` | The whole chain joined | fixed |
| Discarding | Any chit, instead of placing one. One per turn. The square stays empty for the rest of the game | R, L, H, C `1008:38c8` | Only unplayable chits, with an instant replacement | fixed |
| Unplayable chits | Only those that would found a ninth company. They are dark for this turn and can be discarded. Mergers are always allowed | R, H, C `1008:38c8` | Chits between two "safe" companies were dead and removed | fixed |

## Founding

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| When | A chit is placed next to a single square and no company is adjacent. The adjacent singles join | R, C `1008:51fd` | The whole chain joined | fixed |
| Choice | The player picks any company not on the board. The dialog cannot be cancelled | L, D `CHOOSE COMPANY` | Same | matches |
| Bonus | 10 shares, even beyond the share limit | L, H, C `1008:51fd` | 10 shares, limited by the bank | fixed |

## Buying and selling

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| How much | As much as cash and the share limit allow, in any number of companies. $2,500 buys 62 shares at $40 | L, R, C `1008:422f` | 3 shares per turn in total | fixed |
| Share limit | 1,500 per company for all players together, range 500 to 10,000,000. Kept shares of defunct companies count | L, R, C `1008:422f`, `1070:0002` | 25 per company | fixed |
| Purchase limit | Option, off by default: 500 per company and turn. At least 100 and at most the share limit. Selling gives allowance back | R, C `1008:422f`, H | On in effect, for all companies together | fixed |
| Selling | Any number of shares of active companies, any time after placing, at the current price | R, L, H | Same | matches |
| Sell All Shares | Sells everything in active companies | C `1008:bbb8`, H | Same | matches |
| Shares of inactive companies | Cannot be sold and pay no dividend | R, H | Same | matches |

## Mergers

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| Survivor | The company with the higher **share price**. Nobody chooses | R, C `1008:2448`, H | The larger one by squares | fixed |
| Equal prices | The new square first joins one of the companies, looking left, up, down, right. That company goes under | R (2 cases), C `1008:1abd`, `1008:2448` | The player chose | fixed |
| More than two companies | One after another, at the prices from before the placement. The last different neighbour looking up, down, left, right comes first | R, C `1008:2448` | Smallest first | fixed |
| Safe companies | There are none. Any company can go under | R, C `1008:2448` | Safe from 11 squares | fixed |
| First bonus | High: 40 × price + $400. Medium: 42.5 × price + $250. Low: 16.875 × price + $250 | R, L, C `1048:0bd8` | 10 × price | fixed |
| Second bonus | Half the first | R, L, C `1008:2448` | 5 × price | fixed |
| Tie for first | The first bonus is split evenly, and the second place is **still paid**. Holdings of 51, 51 and 20 American shares at $23 each get $613.75 | L, C `1008:2448` | Tied players split both bonuses, second got nothing | fixed |
| Tie for second | The second bonus is split evenly | R, C `1008:2448` | Same | matches |
| Only one shareholder | Gets the first bonus only | R, C `1008:2448` | Got both | fixed |
| Largest holding is 1 share | Its holders get both bonuses. This is a side effect of how the original searches for the maximum, and is kept | R, C `1008:2448` | Not handled | fixed |
| Order of decisions | The active player, then the others in turn order | L, R, C `1008:2448` | Same | matches |
| Sell | At the price from before the merger | L, R | Same | matches |
| Trade | Two for one. An odd share is lost: 41 shares give 20 | L, R, C `1008:2448` | Odd numbers were rejected | fixed |
| Keep | Any split into keep, trade and sell. Kept shares are worth something again when the company is founded again | L, D `KEEP_SHARES`, H | Same | matches |
| Hard Share Limits off | Trades may go beyond the share limit | R, H | Same as an option, but on by default | fixed |
| Hard Share Limits on | Trades stop at the limit and the rest is sold: "5 shares could not be traded." | L, H, C `1008:2448` | The trade was rejected | fixed |

## End of the game

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| One company left | Ends when exactly one company is active, more turns than a quarter of the squares were played, and no free square can become part of a new company | R, C `1008:7591` | Ended when all companies were "safe" or one had 41 squares | fixed |
| Chits used up | Ends after (players × chits ÷ 2) turns that start with no chits left to draw | R, H, C `1008:38c8` | Ended when nobody could place | fixed |
| Final wealth | Cash plus shares at the current price. No last bonuses, nothing is sold | R, L, C `1008:35ac` | Final bonuses, then everything was sold | fixed |
| Ranking | By wealth. Equal wealth shares a rank | C `1008:35ac`, D `GAME_OVER` | One winner only | fixed, as new `finalStandings` |

## Computer players

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| Levels | Dumb and Smart. Same routines, but Dumb multiplies its weights with random numbers | D `NEW GAME`, C `1008:963a`, `1008:a397` | Two levels with invented rules | fixed |
| Choosing a chit | Highest score for founding, extending or merging. Useful chits are held back every second turn. Without a candidate the first chit is discarded | R (every Smart choice), C `1008:963a`, `91bd`, `93e6`, `88d9` | Invented scores | fixed |
| Choosing a company | Fixed preferences by price group and shares held | R, C `1048:0988` | Invented scores | fixed |
| Buying | Sells everything, then buys anew by weight in up to three rounds, then spends the rest | R (every Smart trade), C `1008:a397` | Up to 3 shares | fixed |
| Defunct shares | Trades all if half the survivor's price is over 80% of the defunct price, else sells all. Never keeps any | R, C `1048:0b6b` | Invented rules, which also decided for **human** shareholders | fixed |
| Dumb: how often it errs | Random factors as in the code | C `1008:963a`, `1008:a397` | Invented | **unproven**: the ranges are read from the code. In the replays the moves of Dumb players are fed in, because their random numbers cannot be repeated |
| Change To Computer | The active player hands over before placing, and becomes a Smart computer. Greyed out after placing and with blanks | L, C `1008:7a91`, H | Missing | fixed, as new action `SET_PLAYER_CONTROL` |
| Change To Human | Takes effect at that player's next turn | C, H | Missing | **unproven**: built into the same action from the code, but never tried in the original |

## Options

All defaults were read from the dialogs of the running original.

| Option | Default | Effect | Evidence | Our engine before | Status |
|---|---|---|---|---|---|
| Number of Chits | 7 | See Setup | L, R (3, 4, 7, 10, 14) | 6 | fixed |
| Columns, Rows | 15, 12 | See Setup | L, R (up to 26 × 20) | 12, 10 | fixed |
| Starting Cash | $2,500 | See Setup | L | $6,000 | fixed |
| Share Limit | 1,500 | See Buying | L, R | 25 | fixed |
| Purchase Limit | off (500) | See Buying | L, R | 3 | fixed |
| Blank Pieces | off | See below | L | off | matches |
| Hide Chits on Play | off | Display only | L, D, H | Missing | fixed, as `hideChitsOnPlay` for the UI |
| Random Dividends | off | Dividend at 3 squares: $0.02 to $7.02 high, $2.02 medium, $1.02 low. It grows per square by itself ÷ start price ÷ 6 (÷ 5 for low) | R, C `1048:10c1` | Other ranges | fixed |
| Pay Dividends | **on** | See A turn | L, R | off | fixed |
| Random Share Costs | off | Start price $20 to $59 high, $10 to $29 medium, $5 to $13 low | R, C `1048:10c1` | Other ranges | fixed |
| Hard Share Limits | off | See Mergers | L, R | on | fixed |
| Show Discarded Pieces (menu) | off | Display only: marks discarded squares with an X | L, H | Also decided whether a square was used up | fixed |
| Share Graph in Front, Slow Computer Turns (menu) | off | Display only | L | Missing | UI only, nothing to do in the engine |

## Blank pieces

| Rule | Original | Evidence | Our engine before | Status |
|---|---|---|---|---|
| Frequency | Each draw has a 1 in 80 chance to be a blank instead of a square, and still counts as one draw | C `1008:21eb`, `1008:1e95`. One was drawn live | Exactly 4 per game | fixed |
| With computers | Not possible | C `1008:687f` | Allowed | fixed |
| Where | On any free square, also on a discarded one | L, H | Not on discarded squares | fixed |
| The chit of that square | Is out of the game. A player holding it gets a new one at once | L, H, C `1008:57a7` | Only removed from the pool | fixed |
| Discarding a blank | Allowed. No square is marked | L | Not allowed | fixed |
| Blank that would found a ninth company | A bug: the dialog opens with an empty company list. After OK the blank is used up and both squares are free again | L, C `1068:07dd` | Refused only next to safe companies | differs on purpose: our engine refuses the move |

## Save, load, statistics

| Feature | Original | Evidence | Our engine | Status |
|---|---|---|---|---|
| Save and load | A text file `*.oil` with the full position, at any point | C `1008:0ed2`, `1008:0084`, H | JSON with the full position, at any point | matches in function, **unproven** in detail: loading and saving fail in the original under Wine (Error #123). Old `.oil` files cannot be opened |
| Information box, Company Info | Shares and wealth of every player, price and dividend of a company | D `SHARE_STATS`, `COMPANY_STATS`, H | `getFinalStandings`, `calculateNetWorth`, `getSharePrices`, `calculateCompanyDividend` | data is there, display belongs to the UI |
| Merger Statistics | Shares and bonus of every player | L, D `MERGER STATISTICS` | New `mergerReports` | data is there, display belongs to the UI |
| Wealth bar chart, share graph, War Room, Quick Peek | Drawn from the current holdings | D, H | Same functions as above | data is there, display belongs to the UI |
| Most you can buy | Shown in the buy dialog | L | New `getMaxPurchase` | data is there, display belongs to the UI |

## Where the sources disagree

| Topic | Help says | Program does | Followed |
|---|---|---|---|
| Smallest number of chits | 4 | The dialog accepts 1. Loading a game needs 3 to 14 | Program |
| Dividends | "When you end your turn, your dividends are calculated" | Paid at the start of the player's own turn | Program |
| Blank on a discarded square | Allowed | Allowed when dragged. The typed dialog refuses it: "Square Not Available" | Help and dragging |
| Random share costs | "determined on creation" | Rolled once, at the start of the game | Program |
| Trading on a full company | Hard limits "prevent" it | The part that fits is traded, the rest is sold | Program |

## Known differences

- **Blank founding a ninth company.** We refuse it instead of copying the bug described under Blank pieces.
- **Rounding.** The original uses 48-bit numbers, we use 64-bit. No difference reached one cent in the recorded games.
- **Random numbers.** The generator differs, so a deal cannot be repeated from the original. The distributions are the same.
- **Hard Share Limits when already above the limit.** We treat the room left as 0. The original would calculate with a negative number.
- **Empty hand.** A player without chits can end the turn. This happens with very small hands only.
- **One player with one chit.** The game ends one turn after the last draw. By the formula it would be zero.
- **A blank onto your own chit's square.** The new chit comes at your next turn, as with every chit you use.

## Errors in the older documents

`docs/game_rules.md` was not changed. These parts of it are not in the original: safe companies from 11 squares, illegal mergers, the price groups, bonuses of 10 and 5 times the price, both bonuses for a sole holder, no second bonus after a tie for first, the end of the game at 41 squares, and the final bonuses.

## API changes

### State and options

| Old | New |
|---|---|
| `GameConfig.ruleset: 'oilbaron_classic' \| 'modern_balanced'` | `'oilbaron_classic'` only |
| `GameConfig.majorityBonusMultiplier`, `minorityBonusMultiplier`, `enableEighthCompany` | Removed |
| `GameConfig.safeThreshold` | Kept, but has no effect |
| `GameConfig.maxSharesPerPurchase`: per turn, always on | Per company and turn, only with `purchaseLimit: true` |
| – | `GameConfig.hideChitsOnPlay?` |
| `PlayerState.hand: TileCoord[]` | `HandTile[]`: also `slot`, `age`, `blocked`. `blocked` chits are the dark ones |
| `CompanyState.isSafe` | Kept, always `false` |
| – | `GameState.tileReserve`, `turnPurchasedShares`, `turnNumber`, `emptyPoolTurns`, `mergerReports`, `finalStandings` |
| – | `PendingMergerState.bonuses`, `CompanyDefinition.dividendBase`, `dividendDelta` |
| `lastDividendPayout`: of the player who just ended the turn | Of the player whose turn just began |

### Actions

| Old | New |
|---|---|
| `DISCARD_DEAD_TILE`: only dead chits, new chit at once, then place | Any chit. Takes the place of placing one, then phase `buy_shares` |
| `CHOOSE_MERGER_SURVIVOR` | Still in the type, always throws. Phase `choose_merger_survivor` never occurs |
| `DISPOSE_MERGER_SHARES`: even `trade`, `hold` could be left out | Any `trade`. `sell + trade + hold` must equal the shares held |
| `END_TURN` without a legal move | Throws until a chit is placed or discarded, unless the hand is empty |
| – | `SET_PLAYER_CONTROL { playerId, control: 'human' \| 'computer' }` |

### Functions

| Old | New |
|---|---|
| `MODERN_BALANCED_CONFIG` | Removed |
| `generateTilePool(rows, cols, allowBlanks?)` | `generateTilePool(rows, cols)`. Blanks: `createDrawPile(rows, cols, allowBlanks, rng)` |
| `classifyMove(…)` may return `illegal_safe_merger` | Never does. `founding` has `blocked: boolean` |
| `canBuyShares`, `buyShares`, `validateSharePurchases`: last parameter is the limit per turn | It is the allowance per company, unlimited by default |
| `determineSurvivingCompany(…)` | `findJoinedCompany(board, coord, prices)`, `findNextMerger(board, coord, prices)` |
| `getDefunctCompanyQueue(…)` | Removed. Use `findNextMerger` |
| `calculateMergerBonuses(companyId, …)` | `calculateMergerBonuses(definition, price, players)` |
| `consolidateMergerTerritory(…, coord)` | `consolidateMergerTerritory(board, defunctId, survivorId)` |
| `liquidateGame(state)` | Removed. Use `getFinalStandings(state)` |
| `getBestMergerSurvivor` | Removed |
| `getBestSharePurchases` | `getBestShareTrades`: returns `{ sales, purchases }` |
| `simulateAiTurn` decided for human shareholders | Stops in phase `dispose_merger_shares` when a human must decide. Call it again afterwards |
| `playFullGameAi` | Same, computers only |
| `setupGame(config)` without players: human and computer | Two humans |
| Saves: format 1 | Format 2. Format 1 saves are refused, because their positions belong to other rules |
| – | `getMaxPurchase`, `getPurchaseAllowance`, `countHeldShares`, `getSharePrices`, `validateGameConfig`, `OPTION_LIMITS`, `formatSquare`, `parseSquare` |

### What the UI has to change

1. Draw the board from `config.boardRows` and `config.boardCols` (12 × 15). `GameScene` has 10 × 12 built in.
2. Offer Discard for every chit. `ConcessionsTray` offers it only for `illegal_safe_merger`, which no longer occurs. **Until then a player whose chits are all dark cannot finish the turn.** Mark `blocked` chits as dark.
3. Add a dialog for human shareholders in phase `dispose_merger_shares`, also during computer turns.
4. Limit purchases by `getMaxPurchase(state, companyId)`. `StockScene` allows 3 shares.
5. Show cents in prices and dividends.

## Tests

These existing tests expected rules the original does not have, and were corrected or replaced:

- **board**: joining whole chains, dead chits between safe companies, exactly 4 blanks.
- **config, setup**: old defaults, seven companies, 4 blanks, old random ranges.
- **market**: price cap at 41 squares, rounded dividends and their rates, one purchase limit for all companies.
- **merger**: survivor by size and by choice, bonuses of 10 and 5 times the price, sole holder and tie rules, rejected trades, order of several mergers.
- **reducer**: refill and dividends at the end of the turn, discarding dead chits only, survivor choice, end of the game by safe companies or 41 squares, final sale, the modern ruleset.
- **ai**: all expectations about scores, purchases and survivor choice.
- **persistence**: format number only.

New are `originalGames.test.ts` (recorded games) and `simulation.test.ts` (whole games).

The simulation plays 54 computer-only games and 54 games with humans acting at random, over all player counts and nine option sets. After every action it checks cash, share totals, company sizes and chits. A longer run with `VITE_SIM_GAMES=324` (648 games in total) was clean: no crash, no stuck turn, no negative cash, every game ended.
