# Proxy Forge, static build

The Python app's features, rebuilt to run entirely in the visitor's browser, so it can be hosted as static files on Cloudflare's free plan with nothing to bill. The Python app (`proxy_forge/`) stays the reference and the real app until the static build passes the side-by-side parity check; nothing here changes how it behaves.

Plain ES modules with no build step, like the Python app's own page. The only libraries are vendored files: [pdf-lib](https://pdf-lib.js.org) (MIT) for the PDF and [fflate](https://github.com/101arrowz/fflate) (MIT) for the ZIP.

## What works now (phases 0 and 1)

- **Paste a list, get a PDF.** The deck list is read exactly like `deck.py` (counts, `4x`, `(SET) 123`, `SB:`, headings, Archidekt's `[Category]` tags, `*F*`, `| art:`, `| stamp:`, `| token:`). Each card prints its official Scryfall scan: the printing the list names, or the card's default printing, padded to 750 x 1050 and marked "PROXY | not for sale" like `scans.official`.
- **Batches of about 10.** Cards resolve through Scryfall's `/cards/collection`, and each batch shows in the Gallery as soon as it lands, so the first cards can be looked over while the rest load. DFCs are a card per face; split and adventure cards are one card; tokens print last; `| token:` words pick the matching token.
- **Scryfall's rules.** One queue spaces calls 500 ms apart; a 429 pauses it for 30 s with a notice and retries once, never in a loop. Card data is kept 24 h and scans for good in the visitor's own IndexedDB, so a second visit asks Scryfall nothing.
- **Print.** PDF on Letter or A4, cards at real size (63 x 88 mm, or 2.5 x 3.5 in), margin, gap, turn, bleed and dashed cut lines, skip basic lands, every copy or one each. Sheets are drawn exactly as `export.sheets` draws them, then put in the PDF at the paper's size. PNG ZIP named like the Python app's (`001 Sol Ring.png`).
- **UI upgrades from the plan (phase 1's four):** Quick print on the first screen; the live list check (unknown names and bad `| token:` words underlined as you type, with a one-tap fix for misspellings); the batch progress panel with cached counts; the sheet preview at actual size with a ruler.
- **Forge kit look**, dark and light, with the theme switch kept; desktop rail and phone tab bar.

Not yet: the card renderer and BYO fonts (phase 2), Archive and Vault (3), backs, duplex, die press and print-shop ZIP (4), the studio (5), file and deck-site imports (6). A custom token (`| token: ... custom`) shows as waiting for the renderer.

## Run it

```
node serve.mjs          # http://127.0.0.1:7871 (any static server works; this one also sends the _headers security policy)
```

## Side by side with the Python app (git worktree)

The parity check means running both apps at once on the same deck. Rather than switching branches back and forth, the static branch is checked out in a second folder with `git worktree`, so both run from one clone:

```
git worktree add ..\proxy-forge-static feat/static-rewrite     # once, from the main clone
..\proxy-forge-static\static-app\side-by-side.ps1               # Python app on 7870, static build on 7871, both opened
```

## Tests

Playwright, walking every phase-1 flow end to end. Scryfall is replaced by a stand-in (`tests/scryfall-mock.js`) with synthetic cards, so the tests need no network and give the same answer every time.

```
npm install                  # @playwright/test only
npx playwright install chromium
npm test                     # flows + parity + screenshots
npm run test:visual          # screenshots only
npm run test:update-shots    # after a deliberate look change; look at the new pictures before committing
```

On the 5090 PC, keep Playwright's browsers off C: by setting `PLAYWRIGHT_BROWSERS_PATH` to a folder on D: before `npx playwright install`. `PF_CHROMIUM` can point the tests at another Chromium instead.

- `tests/phase1.spec.js`: paste, batches, the list check and its fix, rate spacing and the cache, a 429, Quick print PDFs (Letter, A4, skip basics), the sheet preview, the PDF and ZIP from the Print step, the theme, a phone.
- `tests/parity.spec.js`: the parity harness (below).
- `tests/visual.spec.js`: screenshot comparison of the Deck, Gallery and Print screens in both themes and on a phone, plus measurable parts of the UI heuristic written at its top (tap targets, no sideways scroll). Baselines are per platform in `tests/__screenshots__`; a missing one is written on the first run, so the first run on Windows makes the Windows set.

## Parity harness

`parity/make_reference.py` runs the real Python code (`deck.py`, `tokens.py`, `export.py`, `scans.py`) on fixed inputs and writes `parity/reference/`: the test deck read line by line, 108 print layouts with every cell and bleed, the die layout, the padded scan, and three whole sheets as pictures. The card pictures are synthetic (flat colours drawn by the script), so nothing of Wizards' is used. `tests/parity.spec.js` checks the JS ports against them: reading and layouts must match exactly, pictures to within resampling noise (under 0.05% of pixels differ).

```
python static-app/parity/make_reference.py     # from the repo root, with the Python app's .venv; re-run after changing those modules
```

## Hosting (not deployed yet)

`wrangler.jsonc` is an assets-only Worker: no script, so no billed requests on Workers Free. `_headers` carries the security policy (the page may only call Scryfall), and `.assetsignore` keeps tests and tools out of the upload. The plan is a free workers.dev address first, link-only for friends.

## Licences and Wizards

Shipped fonts are open: Saira Condensed and Inter (SIL OFL). No Wizards fonts, card backs or logos are in this folder or the deploy. The footer says the site is unofficial and not approved by Wizards, card data and images are credited to Scryfall, and every card keeps the "PROXY | not for sale" line.
