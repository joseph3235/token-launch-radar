# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/joseph3235/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/joseph3235/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for the sealed DefiLlama snapshot (2026-11-14, 758 protocols).
It scores every pre-token protocol with the radar-2 model — implied value from
the snapshot's own numbers (TVL, 7-day change, age with no token, category,
chain count) — and ranks the 40 watchlist protocols (floor TVL $50M) plus 160
smaller early pre-token protocols below the floor, for 200 rows. 24 protocols
whose token already trades are set aside on the Live tab, never scored as
pre-token. Every row carries a concrete farm plan: the action, its cost, and
its time. A static, no-network dashboard (`dashboard/`) sorts, filters, and
searches the board, shows each protocol's model inputs and farm plan, and
includes a what-if calculator that re-prices one row without touching the
submitted board.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

Requires Node.js 22+. No dependencies, no network. It writes `out/board.json`
(the ranked board), `out/data.js` (the dashboard dataset), copies
`dashboard/` and `screenshots/` into `out/`, and writes `out/dossier.json`
last. Open `out/dashboard/index.html` in a browser to use the dashboard.
