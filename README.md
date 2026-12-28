<p align="center">
  <img src="./icons/icon-192.png" alt="Bounty Ludo icon" width="96" height="96" />
</p>

<h1 align="center">Bounty Ludo</h1>

<p align="center">
  A fast, zero-dependency, installable <strong>Points Ludo</strong> web app built for 4 friends playing pass-and-play on one phone — with leader bounties, passive home income, smart dice rules, and offline PWA support.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/stack-HTML%20%7C%20CSS%20%7C%20JS-1f6cf5?style=flat-square" alt="Plain HTML, CSS, JS" />
  <img src="https://img.shields.io/badge/dependencies-zero-00a846?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/PWA-offline%20ready-ffb020?style=flat-square" alt="Offline Ready PWA" />
  <img src="https://img.shields.io/badge/tests-25%20%2F%2025%20passing-199a5d?style=flat-square" alt="25 of 25 tests passing" />
</p>

<p align="center">
  <img src="./docs/screenshot.png" alt="Bounty Ludo mobile game screen showing glossy 3D pin pawns and active player dice box" width="380" />
</p>

---

## Highlights

- **Built for one-phone couch play:** 4 seats clockwise (**Red → Green → Yellow → Blue**), all Human by default, with optional balanced **AI** seats.
- **Single-screen portrait UI:** Fits `360×640` through `430×932` with zero scrolling, respecting phone safe areas. Player boxes sit right next to their own yards, with the die embedded inside the active player's box.
- **Original crisp visuals & audio:** Locally bundled `Lilita One` font (with OFL licence), custom glossy 3D pin-shaped pawns with clear side-by-side stacking separation, smooth hop/kill/crown-transfer animations, winner confetti, and procedural Web Audio sound effects (zero external assets).
- **Installable offline PWA:** Includes `manifest.json`, custom `192`/`512`/`maskable`/`apple-touch` PNG icons, and a versioned Service Worker (`sw.js`) so friends can install it right from your website link and play offline.
- **Clean architecture:** Rules logic (`engine.js`) and AI (`ai.js`) are completely DOM-free and shared identically across the app and `tests.html`.

---

## Game Rules

### Movement & Dice
- **Yard exit:** Roll a **6** to bring a pawn out onto its start cell.
- **Exact home:** Overshooting home (`step 56`) is not allowed.
- **Safe cells:** All 4 start cells, all 4 star cells, and home columns (`51–55`). No kills there.
- **No blocking:** Pawns may pass or share any cell.
- **Kills:** Landing on a non-safe track cell with opponent pawns sends all of them back to their yards (each counts as 1 kill).
- **Extra roll (non-stacking):** 1 extra roll for a **6**, a **kill**, or reaching **home**. A 6 grants an extra roll even if no move is possible.
- **Auto-play single move:** If only 1 legal move exists, it plays automatically.
- **Dice Boost & Pity:**
  - With ≥1 pawn in the yard and **0–1 pawn on the shared track (`0–50`)**, `P(6) = 25%` (escalates to `50%` at 5 dry rolls, `100%` at 7 dry rolls). Home-lane (`51–55`) and finished (`56`) pawns do not count as on track.
  - With ≥1 pawn in the yard and **2+ pawns on track (`0–50`)**, `P(6)` starts at fair `1/6` (escalates to `30%` at 6 dry rolls, `50%` at 9, `100%` at 12).
  - With **0 pawns in the yard**, the die is always fair (`1/6`).
- **No Third Six:** After two 6s in a row in the same turn, the next roll is `1–5` only (equally likely). Overrides boost; any non-6 resets the count.
- **Auto-Save & Pull-to-Refresh Guard:** State saves automatically to `localStorage` after every roll and move so accidental reloads resume cleanly (including any pending dice roll) without re-rolling. Pull-to-refresh and page bounce are blocked while keeping scrollable modals smooth.

### Scoring & Winning
| Event | Points |
| --- | --- |
| Normal kill | **+10** to killer |
| Leader kill *(sole leader > 0 pts, checked before each kill)* | **+15** to killer |
| Home income *(per killed pawn, to every player **except** the victim; killer & finished included)* | **0→0 · 1→2 · 2→3 · 3→4 · 4→5** (pawns at step `56`) |
| Finish bonus *(all 4 pawns home)* | **1st +50 · 2nd +35 · 3rd +20 · 4th +0** |

- **Tie = no leader:** If top scores are tied, no crown is shown and kills award `+10`.
- **Game end:** Ends immediately when **3 players** finish. Finished players are skipped for turns.
- **Winner tie-breakers:** Highest points → more kills → better finishing position.

---

## Project Structure

```text
├── index.html          # Main app shell (normal scripts, works via file:// too)
├── styles.css          # Portrait mobile-first layout, animations, modals
├── config.js           # Single source of truth for points, odds, timings & AI weights
├── engine.js           # Pure rules & state machine (zero DOM)
├── ai.js               # Balanced computer player evaluator (zero DOM)
├── board.js            # 15×15 SVG board, 3D pin pawns, stacking & kill bursts
├── sound.js            # Procedural Web Audio synthesizer + persistent mute toggle
├── ui.js               # Player panels, dice box, popups, modals, confetti
├── app.js              # Controller, turn loop, input lock, local ?test=1 & SW register
├── manifest.json       # Web App Manifest (relative paths for Vercel / GitHub Pages)
├── sw.js               # Offline Service Worker with versioned cache cleanup
├── vercel.json         # Clean cache headers for sw.js & manifest.json
├── tests.html          # Browser test runner (11 required + 14 edge-case tests)
├── fonts/              # Local LilitaOne-Regular.ttf + OFL.txt licence
└── icons/              # Custom PNG icons (192, 512, maskable-512, apple-touch-180)
```

---

## Run Locally & Test

- **Play:** Double-click `index.html` in any browser (no server or build step needed).
- **Local Test Mode:** Open `index.html?test=1` locally (`file://` or `localhost`) to force dice values, place pawns anywhere, set consecutive 6s, or adjust points. Automatically **disabled** on public websites.
- **Run Automated Tests:** Open `tests.html` in your browser to run all **11 required tests + 14 extra checks**, including:
  - 10,000 rolls after two 6s (`0` sixes)
  - 100,000 boosted rolls (`6 ≈ 25%`, `1–5 ≈ 15%` each)
  - All 8 dice-odds cases, new home-income table (`0→0, 1→2, 2→3, 3→4, 4→5`), and save/resume validation
  - Leader kill, tied-score no-leader, victim home-point exclusion, finish-order checks
  - 500 simulated AI-only games (all finish cleanly with no errors or stuck turns)

## Customize Point Values & Pacing

Edit `POINTS`, `DICE`, `TIMINGS`, or `AI_WEIGHTS` in [`config.js`](./config.js). The in-game **Rules** modal updates automatically from `config.js`.

---

## Deploy on Vercel & Install on Your Phone

### Deploy
1. Push this repo to GitHub.
2. Go to [vercel.com/new](https://vercel.com/new), import your `bounty-ludo` repository, and click **Deploy** (no build command or framework needed).
3. Share your `https://your-project.vercel.app` link with friends!

### Install on Android (Chrome)
1. Open the link in **Chrome**.
2. Tap **Menu (⋮)** → **Install app** (or **Add to Home screen**), or tap **Install App** inside the game's `☰` menu when available.

### Install on iPhone (Safari)
1. Open the link in **Safari**.
2. Tap **Share** (`□↑`) → **Add to Home Screen** → **Add**.

*(After the first visit, the game launches full-screen and works completely offline. When updating files later, bump `CACHE_VERSION` in `sw.js` so phones automatically fetch the new cache.)*

---

## Licence

Original code & artwork created for **Bounty Ludo**. The bundled **Lilita One** font is licensed under the SIL Open Font License (`fonts/OFL.txt`).
