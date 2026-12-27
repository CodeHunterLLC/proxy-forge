"""Parity references for the static build: what the Python app does with the same inputs, written to parity/reference/ (JSON plus sheet pictures).

Run from the repo root with the Python app's own environment (Pillow and httpx): `python static-app/parity/make_reference.py`. The static build's Playwright
parity test (tests/parity.spec.js) loads these and checks the JS ports give the same answers: the deck list read line for line, every print layout, the bleed
around each slot, the padded scan, and whole sheets compared pixel by pixel. The card pictures are synthetic (flat colours drawn here), so nothing of
Wizards' is used or committed. Re-run it after changing deck.py, tokens.py, export.py or scans.py, and commit what changes.
"""
from __future__ import annotations

import json
import sys
from dataclasses import asdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT))

from PIL import Image, ImageDraw  # noqa: E402

from proxy_forge import deck, export, scans, tokens  # noqa: E402

FIX, REF = HERE / "fixtures", HERE / "reference"


def synthetic_cards() -> list[Path]:
    """Three 750x1050 card pictures: a black border, a white border, and one whose edges are busy (so bleed mirrors them instead of filling a colour)."""
    FIX.mkdir(parents=True, exist_ok=True)
    out = []
    specs = [((12, 12, 12), (46, 92, 62), (196, 170, 96)), ((246, 244, 238), (52, 84, 140), (220, 120, 60)), (None, (120, 60, 90), (60, 140, 160))]
    for i, (border, art, box) in enumerate(specs):
        im = Image.new("RGB", (750, 1050), border or (90, 90, 90))
        d = ImageDraw.Draw(im)
        if border is None:                                              # stripes run to every edge: no plain border
            for x in range(0, 750, 50):
                d.rectangle((x, 0, x + 24, 1049), fill=(200, 200, 60))
        d.rectangle((40, 40, 709, 110), fill=box)
        d.rectangle((40, 130, 709, 560), fill=art)
        d.rectangle((40, 580, 709, 640), fill=box)
        d.rectangle((40, 660, 709, 980), fill=(233, 227, 214))
        d.ellipse((300, 250, 450, 400), fill=(240, 240, 240))
        p = FIX / f"card-{i + 1}.png"
        im.save(p, optimize=True)
        out.append(p)
    return out


def synthetic_scan() -> Path:
    """A 745x1040 'scan' with transparent rounded corners and a dark red border, the shape Scryfall's png images have."""
    im = Image.new("RGBA", (745, 1040), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, 744, 1039), radius=36, fill=(92, 20, 24, 255))
    d.rectangle((30, 30, 714, 1009), fill=(210, 190, 150, 255))
    d.rectangle((50, 120, 694, 560), fill=(40, 70, 110, 255))
    p = FIX / "scan.png"
    im.save(p, optimize=True)
    return p


LAYOUTS = [dict(paper=p, size=s, margin_mm=m, gap_mm=g, turn=t) for p in ("letter", "a4") for s in ("mtg", "inch") for m in (0.0, 5.0, 12.5) for g in (0.0, 2.0, 6.5)
           for t in ("auto", "never", "always")]
SHEETS = {
    "sheet-letter": dict(paper="letter", marks=True, bleed_mm=5.0, gap_mm=0.0),
    "sheet-a4-turned": dict(paper="a4", marks=True, bleed_mm=2.0, gap_mm=3.0, turn="always"),
    "sheet-letter-plain": dict(paper="letter", marks=False, bleed_mm=0.0, gap_mm=1.0, size="inch"),
}
TOKEN_SPECS = ["1/1 green and white", "4/4 green with trample", "0/0 artifact custom", "2/2 W flying vigilance", "colorless 1/1 snow",
               "*/* black legendary with \"Sacrifice this token: Draw a card.\"", "3/3 gren beast", "X/X GW", "1/1 red elemental with haste and menace"]


def layout_dict(lay: export.Layout) -> dict:
    return {"page": list(lay.page), "card": list(lay.card), "cols": lay.cols, "rows": lay.rows, "turned": lay.turned, "gap": lay.gap, "origin": list(lay.origin),
            "gap_y": lay.gap_y, "per_page": lay.per_page}


def main() -> None:
    REF.mkdir(parents=True, exist_ok=True)
    cards = synthetic_cards()
    scan = synthetic_scan()
    text = (HERE / "test-deck.txt").read_text(encoding="utf-8")
    ref: dict = {"deck": [asdict(e) for e in deck.parse(text)], "tokens": {s: tokens.parse_spec(s) for s in TOKEN_SPECS}, "layouts": [], "basics": {}}
    for kw in LAYOUTS:
        try:
            lay = export.best_layout(**kw)
        except ValueError as e:
            ref["layouts"].append({"args": kw, "error": str(e)})
            continue
        bl, mg = export._px(5.0), export._px(kw["margin_mm"])
        ref["layouts"].append({"args": kw, "layout": layout_dict(lay), "cells": [list(lay.cell(n)) for n in range(lay.per_page)],
                               "bleed": [list(export._bleed_amounts(lay, lay.cell(n), bl, mg)) for n in range(lay.per_page)]})
    die = export.die_layout("letter8")
    ref["die"] = {"layout": layout_dict(die), "cells": [list(die.cell(n)) for n in range(die.per_page)]}
    for name in ("Forest", "Snow-Covered Forest", "snow-covered island", "Wastes", "Forest Dryad", "Dryad Arbor"):
        ref["basics"][name] = export.is_basic_land(name)
    order = [cards[n % 3] for n in range(9)]
    ref["sheets"] = {}
    for name, kw in SHEETS.items():
        pages = export.sheets(order, **kw)
        pages[0].save(REF / f"{name}.png", optimize=True)
        lay = export.best_layout(kw.get("paper", "letter"), kw.get("size", "mtg"), 5.0, kw.get("gap_mm", 0.0), kw.get("turn", "auto"))
        ref["sheets"][name] = {"args": kw, "pages": len(pages), "page_pt": [v * 72 / 300 for v in lay.page]}
    scans.official(scan, mark=False).save(REF / "official.png", optimize=True)
    ref["official_border"] = list(scans._border_colour(Image.open(scan).convert("RGBA")))
    ref["edge_colours"] = {f"card-{i + 1}": {s: (list(c) if (c := export.edge_colour(Image.open(p).convert("RGB"), s)) else None) for s in ("left", "top", "right", "bottom")}
                           for i, p in enumerate(cards)}
    (REF / "reference.json").write_text(json.dumps(ref, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {REF} ({len(ref['layouts'])} layouts, {len(ref['deck'])} deck entries, {len(SHEETS)} sheets)")


if __name__ == "__main__":
    main()
