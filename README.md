# Postmortem

Apple-inspired monochrome Chess.com-style game review & Stockfish analysis extension for Chromium browsers (Chrome, Arc, Brave, Edge, etc.) with switchable **Liquid Glass** (WebGL2) and **Classic** matte themes.

## Features

- **One-click new-tab review**: Finish a match on Chess.com (or Lichess), click the **Postmortem** extension icon (or the white **Postmortem Report** button on Chess.com), and the full game review opens immediately in a new tab.
- **Stockfish 19 Lite WASM (100% local & private)**: Runs inside a dedicated Web Worker with zero external servers, no API limits, and full Multi-PV analysis.
- **Multi-Engine Manager (On-Demand Downloads)**: Ships lightweight (~3 MB) with **Stockfish 19 Lite** built in. Open **Preferences → Chess Engines** to optionally download and cache locally in IndexedDB: **Stockfish 19 Lite MT** (1.6 MB), **Stockfish 19 Full** (94.6 MB), **Stockfish 19 Full MT** (94.5 MB), **Stockfish 18 Lite** (7.0 MB), **Stockfish 18 Full** (107.8 MB), and **Stockfish 17.1 Lite** (6.9 MB). Switch between installed engines live in the **Analysis** tab or before re-analyzing a game, and delete any downloaded engine anytime. Multi-threaded builds use MV3 COOP/COEP `credentialless` isolation automatically inside the installed extension.
- **Complete Chess.com-style Game Review**:
  - Accuracy scores, estimated Game Rating, Skills delta, and ACPL
  - Full 11-badge move classification suite: **Brilliant (`!!`)**, **Great (`!`)**, **Tricky (`!?`)**, **Book**, **Best (`★`)**, **Excellent (`👍`)**, **Good (`✓`)**, **Inaccuracy (`?!`)**, **Mistake (`?`)**, **Miss (`×`)**, and **Blunder (`??`)**
  - Natural-language Coach explanations with real tactical motif detection (forks, pins, hanging pieces, sacrifices, passed pawns, checkmate threats, endgame transitions, time trouble)
  - Interactive **Best Line** & **Refutation** step-through preview
  - Interactive **Retry Mistakes** trainer (play better moves right on the board with hints & feedback)
  - **Live Analysis** workbench (Multi-PV 1–5 lines, unlimited depth, NPS readout, clickable PV moves, free sideline exploration)
  - **Insights** tab: Opening/Middlegame/Endgame phase accuracy, consistency distribution, Material Balance graph, Time Spent per Move chart (parsed from `[%clk]` tags), time-trouble blunder counter, and Turning Points list
  - **3,865 ECO opening positions** (including transpositions) via CC0 `lichess-org/chess-openings`
  - **Library / Import**: Collapsible cached review history, Chess.com player lookup and recent 10 games (official Public Data API), PGN paste & file upload, and Lichess URL/ID import
  - **Export**: Download annotated PGN (with evals, clocks, glyphs, and coach notes) or copy raw PGN / FEN
  - **Dual Themes**: Switchable **Liquid Glass** (WebGL2 refracting controls over a monochrome cursor-reactive backdrop) and **Classic** matte dark theme, plus Paper Light appearance, with semantic colors reserved strictly for analysis classifications
  - **4 Piece Styles**: Light, Staunton (`cburnett`), Minimal, and Outline
  - **Synthesized tactile Web Audio sounds** (zero external audio files)
  - **Keyboard Shortcuts**: `←` / `→` step moves, `Home` / `End` jump, `Space` auto-play, `F` flip board, `Esc` close overlays/previews

## Install in Chromium

1. Download the latest `postmortem-vX.Y.Z.zip` from [Releases](https://github.com/BudhilKon/postmortem/releases/latest) and unzip it (or run `npm install && npm run build` to generate `dist/`).
2. Open `chrome://extensions` in any Chromium browser.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped folder (or `dist/` if building from source).
5. Pin **Postmortem** in your toolbar.
6. After finishing a game on Chess.com or Lichess, click the **Postmortem** icon (or **Postmortem Report** on Chess.com) to open the full review in a new tab.

## Typography Note (San Francisco Font)

CSS prioritizes `"SF Pro Display"` and `"SF Pro Text"` (plus `"SF Mono"`), which render natively on Apple platforms or whenever Apple's official SF Pro fonts are installed locally from Apple Developer (`developer.apple.com/fonts`). Because Apple's SF Pro font license forbids redistributing the font binaries, **Inter Variable** is bundled offline as a high-precision neo-grotesque fallback on Windows.

## GitHub & Daily Update Checks

Postmortem checks `https://api.github.com/repos/BudhilKon/postmortem/releases/latest` once every 24 hours via `chrome.alarms` and displays a subtle update banner (and extension icon badge) whenever a newer release tag is published.

> **Note:** Under Chromium Manifest V3, unpacked extensions cannot overwrite their own files on disk or silently execute remote code. To install an update from GitHub, download the `postmortem-vX.Y.Z.zip` attached to the latest release, replace your unpacked extension folder, and click **Reload** in `chrome://extensions`. Silent zero-click auto-updates require publishing to the Chrome Web Store.

### Publishing a Release

1. Update the version in `package.json`, `public/manifest.json`, and `src/lib/updater.ts`.
2. Commit your changes and push a matching version tag:
   ```bash
   git tag v1.1.1
   git push origin main v1.1.1
   ```
3. `.github/workflows/release.yml` automatically builds `dist/`, runs tests, and attaches `postmortem-vX.Y.Z.zip` to the GitHub Release.
4. Postmortem checks `BudhilKon/postmortem` by default (editable in **Preferences → Updates**).

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
```

## Attributions

- **Stockfish 19 Lite WASM**: GPLv3 (`node_modules/stockfish/Copying.txt`)
- **Openings Dataset**: `lichess-org/chess-openings` (CC0 1.0 Public Domain)
- **Staunton Piece Vectors**: `cburnett` by Colin M.L. Burnett (GPLv2+), sourced from `lichess-org/lila`
- **Minimal Pieces & UI**: Bespoke Postmortem assets
- **Fallback Fonts**: Inter Variable & JetBrains Mono Variable (SIL Open Font License)
