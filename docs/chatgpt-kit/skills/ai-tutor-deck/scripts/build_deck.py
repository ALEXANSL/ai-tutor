#!/usr/bin/env python3
"""AI-TUTOR lesson deck builder (brand book v1, D-153/D-155/D-201).

Turns a lesson plan (JSON) into a 16:9 PPTX in the AI-TUTOR style. Each slide's voice
script goes into the speaker notes as «ОЗВУЧКА: …»; the AI-TUTOR app voices that text
word for word («Озвучити мою презентацію без змін» in Майстерня ШІ).

Usage:
    python build_deck.py plan.json --images DIR --out lesson.pptx
    python build_deck.py --example > plan.json      # a sample plan to start from

Needs: python-pptx, Pillow (both preinstalled in ChatGPT's Python).
"""
from __future__ import annotations

import argparse
import copy
import io
import json
import re
import sys
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt

HERE = Path(__file__).resolve().parent
# In a skill the pictures are in ../assets; in a ChatGPT Project all files sit side by side.
ASSETS = next((d for d in (HERE.parent / "assets", HERE / "assets", HERE, Path("/mnt/data"))
               if (d / "vohnyk-calm.png").exists()), HERE.parent / "assets")

# ---- Brand tokens (docs/brand/brand-book.md, app/src/server/decks/design.ts DECK_THEME) ----
DISPLAY, FONT, MONO = "Unbounded", "Nunito", "Roboto Mono"
INK, NIGHT, CREAM, WHITE = "2B2A28", "1B1830", "FAF6EF", "FFFFFF"
CORAL, TEAL, LILAC, SUN, SKY = "FF7A50", "2EC4B6", "7C6CF0", "FFC53D", "3BA9FF"
ACCENTS = [CORAL, TEAL, LILAC, SUN, SKY]
SUBJECTS = [
    (r"математ|алгебр|геометр", "3BA9FF"), (r"українськ\S* мов", "F2A900"), (r"українськ\S* літ", "FF7A50"),
    (r"зарубіжн|світов\S* літ", "7C6CF0"), (r"істор", "C0662E"), (r"географ|природ", "22A66E"),
    (r"англ", "E5487D"), (r"німец", "1FA89B"), (r"інформат", "7C6CF0"),
]
SIZE = {"title": 50, "heading": 32, "body": 24, "card_title": 24, "card_note": 22, "label": 16, "code": 18}
W, H = 13.333, 7.5
LAYOUTS = {"cover", "picture", "side", "cards", "steps", "compare", "question", "code", "text_example", "quote", "summary"}
NO_VOICE_LIMIT = {"cover", "quote"}
SHORT_VOICE = {"question"}


def subject_color(subject: str) -> str:
    for pattern, color in SUBJECTS:
        if re.search(pattern, subject or "", re.I):
            return color
    return CORAL


def rgb(hex_: str) -> RGBColor:
    return RGBColor.from_string(hex_)


def text_on(hex_: str) -> str:
    """White text on dark colours, ink on light ones (sun, gold)."""
    def lin(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (int(hex_[i:i + 2], 16) for i in (0, 2, 4))
    return INK if 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.3 else WHITE


def tint(hex_: str, share: float) -> str:
    """Mix a colour with white: share=0.14 is the brand's 14 % tint."""
    r, g, b = (int(hex_[i:i + 2], 16) for i in (0, 2, 4))
    return "".join(f"{round(255 - (255 - c) * share):02X}" for c in (r, g, b))


# ---- Low-level drawing ----
class Canvas:
    def __init__(self, prs: Presentation, color: str):
        self.prs, self.color = prs, color
        self.slide = None

    def new(self, background: str = CREAM):
        self.slide = self.prs.slides.add_slide(self.prs.slide_layouts[6])
        fill = self.slide.background.fill
        fill.solid()
        fill.fore_color.rgb = rgb(background)
        return self.slide

    def band(self):
        """The subject colour band, 16 px (0.17 in) at the top of every slide."""
        self.box(0, 0, W, 0.17, self.color, shape=MSO_SHAPE.RECTANGLE)

    def box(self, x, y, w, h, fill, shape=MSO_SHAPE.ROUNDED_RECTANGLE, alpha=None, radius=0.12, line=None):
        s = self.slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
        s.shadow.inherit = False
        if fill is None:
            s.fill.background()
        else:
            s.fill.solid()
            s.fill.fore_color.rgb = rgb(fill)
            if alpha is not None:
                srgb = s.fill._xPr.find(qn("a:solidFill")).find(qn("a:srgbClr"))
                a = srgb.makeelement(qn("a:alpha"), {"val": str(int(alpha * 100000))})
                srgb.append(a)
        if line:
            s.line.color.rgb = rgb(line)
            s.line.width = Pt(2)
        else:
            s.line.fill.background()
        if shape == MSO_SHAPE.ROUNDED_RECTANGLE:
            s.adjustments[0] = min(0.5, radius / max(0.01, min(w, h)))
        s.text_frame.text = ""
        return s

    def text(self, value, x, y, w, h, size, color=INK, font=FONT, bold=False, align=PP_ALIGN.LEFT,
             anchor=MSO_ANCHOR.TOP, runs=None, line_spacing=1.1):
        tb = self.slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        tf = tb.text_frame
        tf.word_wrap = True
        tf.vertical_anchor = anchor
        for side in ("left", "right", "top", "bottom"):
            setattr(tf, f"margin_{side}", Inches(0.04))
        lines = runs if runs is not None else [[(line, {})] for line in str(value).split("\n")]
        for i, parts in enumerate(lines):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.alignment = align
            p.line_spacing = line_spacing
            for chunk, style in parts:
                r = p.add_run()
                r.text = chunk
                f = r.font
                f.name = style.get("font", font)
                f.size = Pt(style.get("size", size))
                f.bold = style.get("bold", bold)
                f.color.rgb = rgb(style.get("color", color))
                if style.get("underline"):
                    f.underline = True
        return tb

    def picture(self, path: Path, x, y, w, h):
        """Crop the picture to the frame (cover), shrink to ≤1600 px JPEG so the PDF stays small."""
        img = Image.open(path).convert("RGB")
        target = w / h
        iw, ih = img.size
        if iw / ih > target:
            nw = int(ih * target)
            img = img.crop(((iw - nw) // 2, 0, (iw - nw) // 2 + nw, ih))
        else:
            nh = int(iw / target)
            img = img.crop((0, (ih - nh) // 3, iw, (ih - nh) // 3 + nh))
        img.thumbnail((1600, 1600))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=80)
        buf.seek(0)
        return self.slide.shapes.add_picture(buf, Inches(x), Inches(y), Inches(w), Inches(h))

    def mascot(self, mood, x, y, size):
        path = ASSETS / f"vohnyk-{mood if mood in {'calm', 'wow', 'think', 'wink', 'joy'} else 'calm'}.png"
        if path.exists():
            self.slide.shapes.add_picture(str(path), Inches(x), Inches(y), Inches(size), Inches(size))

    def badge(self, label, x, y, d, color):
        c = self.box(x, y, d, d, color, shape=MSO_SHAPE.OVAL)
        self.text(label, x, y, d, d, max(14, int(d * 26)), color=text_on(color), font=DISPLAY, bold=True,
                  align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
        return c


# ---- Layouts ----
def heading(cv, s, x=0.7, y=0.5, w=W - 1.4, color=INK):
    if s.get("heading"):
        cv.text(s["heading"], x, y, w, 1.0, SIZE["heading"], color=color, font=DISPLAY, bold=True)


def layout_cover(cv, s, deck, img):
    cv.new(NIGHT if not img else CREAM)
    if img:
        cv.picture(img, 0, 0, W, H)
        cv.box(0.5, 3.0, 8.6, 4.0, NIGHT, alpha=0.78, radius=0.35)
    else:
        cv.box(0.5, 3.0, 8.6, 4.0, NIGHT, radius=0.35)
    cv.band()
    label = " · ".join(v for v in (deck.get("subject"), deck.get("grade")) if v)
    if label:
        cv.box(0.85, 3.3, min(6.5, 0.35 + 0.16 * len(label)), 0.5, cv.color, radius=0.25)
        cv.text(label, 0.95, 3.3, 6.4, 0.5, SIZE["label"] + 2, color=text_on(cv.color), bold=True, anchor=MSO_ANCHOR.MIDDLE)
    cv.text(s.get("heading") or deck["title"], 0.85, 3.95, 8.0, 1.6, 40, color=WHITE, font=DISPLAY, bold=True,
            anchor=MSO_ANCHOR.MIDDLE)
    promise = s.get("items") or deck.get("promise") or []
    if promise:
        lines = [[("Ти дізнаєшся:", {"bold": True, "color": SUN})]] + [[("• " + _item_title(p), {})] for p in promise[:3]]
        cv.text("", 0.85, 5.55, 8.0, 1.4, 20, color=WHITE, runs=lines, line_spacing=1.0)
    cv.mascot(s.get("mood", "wow"), 10.2, 4.3, 2.8)


def layout_picture(cv, s, deck, img):
    cv.new()
    if img:
        cv.picture(img, 0, 0, W, H)
    cv.band()
    lines = []
    if s.get("heading"):
        lines.append([(s["heading"], {"font": DISPLAY, "bold": True, "size": SIZE["heading"]})])
    if s.get("takeaway"):
        lines.append([(s["takeaway"], {"size": SIZE["body"]})])
    if lines:
        cv.box(0.5, 5.0, 9.2, 2.05, NIGHT, alpha=0.78, radius=0.3)
        cv.text("", 0.8, 5.12, 8.7, 1.85, SIZE["body"], color=WHITE, runs=lines, anchor=MSO_ANCHOR.MIDDLE)
    if s.get("caption"):
        cv.box(W - 4.6, 0.4, 4.2, 0.5, WHITE, alpha=0.85, radius=0.25)
        cv.text(s["caption"], W - 4.5, 0.4, 4.0, 0.5, SIZE["label"], anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.CENTER)


def layout_side(cv, s, deck, img):
    cv.new()
    if img:
        cv.picture(img, W * 0.45, 0, W * 0.55, H)
    cv.band()
    heading(cv, s, 0.6, 0.7, W * 0.45 - 1.0)
    if s.get("takeaway"):
        cv.box(0.6, 2.6, 0.12, 2.2, cv.color, shape=MSO_SHAPE.RECTANGLE)
        cv.text(s["takeaway"], 0.95, 2.5, W * 0.45 - 1.4, 3.0, SIZE["body"] + 4, bold=True, anchor=MSO_ANCHOR.MIDDLE)
    if s.get("caption"):
        cv.text(s["caption"], 0.6, H - 1.1, W * 0.45 - 1.0, 0.6, SIZE["label"], color="6B6863")


def _item_title(item):
    return item.get("title", "") if isinstance(item, dict) else str(item)


def _item_note(item):
    return item.get("note", "") if isinstance(item, dict) else ""


def layout_cards(cv, s, deck, img):
    cv.new()
    cv.band()
    heading(cv, s)
    items = (s.get("items") or [])[:4]
    left, top, area_w = 0.7, 1.75, W - 1.4
    if img:
        cv.picture(img, W - 4.9, 1.75, 4.2, 5.2)
        area_w = W - 6.0
    n = max(1, len(items))
    gap = 0.3
    ch = (H - top - 0.5 - gap * (n - 1)) / n if img or n > 3 else 4.9
    cw = area_w if img or n > 3 else (area_w - gap * (n - 1)) / n
    for i, item in enumerate(items):
        color = ACCENTS[i % len(ACCENTS)]
        if img or n > 3:
            x, y, w, h = left, top + i * (ch + gap), cw, ch
            cv.box(x, y, w, h, tint(color, 0.16), radius=0.25)
            cv.badge(str(i + 1), x + 0.25, y + (h - 0.7) / 2, 0.7, color)
            runs = [[(_item_title(item), {"font": DISPLAY, "bold": True, "size": SIZE["card_title"] - 2})]]
            if _item_note(item):
                runs.append([(_item_note(item), {"size": SIZE["card_note"] - 2})])
            cv.text("", x + 1.15, y + 0.08, w - 1.35, h - 0.16, SIZE["card_note"], runs=runs, anchor=MSO_ANCHOR.MIDDLE)
        else:
            x, y, w, h = left + i * (cw + gap), top, cw, ch
            cv.box(x, y, w, h, tint(color, 0.16), radius=0.3)
            cv.badge(str(i + 1), x + (w - 1.0) / 2, y + 0.4, 1.0, color)
            cv.text(_item_title(item), x + 0.3, y + 1.6, w - 0.6, 1.2, SIZE["card_title"], font=DISPLAY, bold=True,
                    align=PP_ALIGN.CENTER)
            if _item_note(item):
                cv.text(_item_note(item), x + 0.3, y + 2.85, w - 0.6, h - 3.0, SIZE["card_note"], align=PP_ALIGN.CENTER)


def layout_steps(cv, s, deck, img):
    cv.new()
    cv.band()
    heading(cv, s)
    items = (s.get("items") or [])[:5]
    n = max(1, len(items))
    top = 2.0 if not img else 1.8
    area_w = W - 1.4
    if img:
        cv.picture(img, 0.7, 4.75, W - 1.4, 2.35)
    gap = 0.45
    w = (area_w - gap * (n - 1)) / n
    h = 2.7 if img else 4.2
    for i, item in enumerate(items):
        x = 0.7 + i * (w + gap)
        color = ACCENTS[i % len(ACCENTS)]
        cv.box(x, top, w, h, tint(color, 0.16), radius=0.3)
        cv.badge(str(i + 1), x + 0.25, top + 0.25, 0.75, color)
        runs = [[(_item_title(item), {"font": DISPLAY, "bold": True, "size": SIZE["card_title"] - (4 if n > 3 else 0)})]]
        if _item_note(item) and not img:
            runs.append([(_item_note(item), {"size": SIZE["card_note"] - (2 if n > 3 else 0)})])
        cv.text("", x + 0.25, top + 1.15, w - 0.5, h - 1.3, SIZE["card_note"], runs=runs)
        if i < n - 1:
            cv.box(x + w + 0.07, top + h / 2 - 0.25, 0.32, 0.5, color, shape=MSO_SHAPE.CHEVRON)


def layout_compare(cv, s, deck, img):
    cv.new()
    cv.band()
    heading(cv, s)
    items = (s.get("items") or [])[:2]
    colors = [CORAL, TEAL]
    w = (W - 1.4 - 0.4) / 2
    for i, item in enumerate(items):
        x = 0.7 + i * (w + 0.4)
        cv.box(x, 1.75, w, 0.85, colors[i], radius=0.25)
        cv.text(_item_title(item), x + 0.3, 1.75, w - 0.6, 0.85, SIZE["card_title"], color=text_on(colors[i]),
                font=DISPLAY, bold=True, anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.CENTER)
        cv.box(x, 2.75, w, 4.25, tint(colors[i], 0.14), radius=0.3)
        points = [p for p in re.split(r"\n|;\s*", _item_note(item)) if p.strip()]
        runs = [[("• " + p.strip(), {})] for p in points] or [[("", {})]]
        cv.text("", x + 0.35, 2.95, w - 0.7, 3.9, SIZE["card_note"], runs=runs, line_spacing=1.2)


def layout_question(cv, s, deck, img):
    cv.new()
    cv.band()
    if img:
        cv.picture(img, W - 5.6, 0.17, 5.6, H - 0.17)
    area_w = (W - 5.6 - 0.9) if img else W - 1.4
    cv.mascot(s.get("mood", "think"), 0.55, 0.55, 2.0)
    cv.text(s.get("heading", ""), 2.75, 0.7, area_w - 2.1, 1.8, SIZE["heading"], font=DISPLAY, bold=True,
            anchor=MSO_ANCHOR.MIDDLE)
    items = (s.get("items") or [])[:4]
    letters = "АБВГ"
    for i, item in enumerate(items):
        y = 2.85 + i * 1.05
        color = ACCENTS[i % len(ACCENTS)]
        cv.box(0.7, y, area_w, 0.85, tint(color, 0.18), radius=0.3)
        cv.badge(letters[i], 0.85, y + 0.1, 0.65, color)
        cv.text(_item_title(item), 1.7, y, area_w - 1.2, 0.85, SIZE["card_note"], anchor=MSO_ANCHOR.MIDDLE)
    if not items and s.get("takeaway"):
        cv.text(s["takeaway"], 0.7, 3.0, area_w, 2.0, SIZE["body"] + 2)


def layout_code(cv, s, deck, img):
    cv.new()
    cv.band()
    heading(cv, s)
    ex = s.get("example") or {}
    source = (ex.get("source") or "").rstrip("\n")
    lines = source.split("\n")[:16]
    highlight = [h for h in ex.get("highlight", []) if h]
    show_result = bool(ex.get("result"))
    ew = 7.4 if show_result else W - 1.4
    top, eh = 1.7, H - 1.7 - 0.45
    cv.box(0.7, top, ew, eh, NIGHT, radius=0.25)
    for i, c in enumerate(("FF5F57", "FEBC2E", "28C840")):
        cv.box(0.95 + i * 0.32, top + 0.2, 0.18, 0.18, c, shape=MSO_SHAPE.OVAL)
    cv.text((ex.get("language") or "код").upper(), 2.1, top + 0.08, 3.0, 0.4, 12, color="A9A4C9", bold=True)
    size = SIZE["code"] if len(lines) <= 12 else 15
    row = size / 72 * 1.32
    for i, line in enumerate(lines):
        y = top + 0.65 + i * row
        if any(h in line for h in highlight):
            cv.box(0.85, y - 0.02, ew - 0.3, row, LILAC, alpha=0.45, radius=0.05)
        cv.text(str(i + 1), 0.85, y, 0.45, row, size - 4, color="6E6A8F", font=MONO, align=PP_ALIGN.RIGHT)
        cv.text(line or " ", 1.4, y, ew - 0.9, row, size, color="F2F0FF", font=MONO, line_spacing=1.0)
    if show_result:
        x, w = 0.7 + ew + 0.35, W - 0.7 - (0.7 + ew + 0.35)
        cv.box(x, top, w, eh, WHITE, radius=0.25, line="D9D4CC")
        cv.box(x, top, w, 0.55, "ECE8E1", radius=0.25)
        label = "Браузер" if (ex.get("language") or "").lower() in {"html", "css"} else "Результат"
        cv.text(label, x + 0.3, top, w - 0.6, 0.55, SIZE["label"], bold=True, anchor=MSO_ANCHOR.MIDDLE, color="6B6863")
        cv.text(ex["result"], x + 0.3, top + 0.75, w - 0.6, eh - 0.9, 20)


def layout_text_example(cv, s, deck, img):
    cv.new()
    cv.band()
    heading(cv, s)
    ex = s.get("example") or {}
    source = ex.get("source", "")
    marks = sorted({h for h in ex.get("highlight", []) if h}, key=len, reverse=True)
    pattern = "(" + "|".join(re.escape(m) for m in marks) + ")" if marks else None
    parts = [p for p in (re.split(pattern, source) if pattern else [source]) if p]
    runs = [[(p, {"color": CORAL, "bold": True, "underline": True} if p in marks else {}) for p in parts]]
    cv.box(0.7, 1.9, W - 1.4, 3.2, WHITE, radius=0.35)
    if ex.get("language"):
        cv.box(1.0, 1.65, 0.35 + 0.15 * len(ex["language"]), 0.5, cv.color, radius=0.25)
        cv.text(ex["language"], 1.1, 1.65, 4.0, 0.5, SIZE["label"], color=text_on(cv.color), bold=True, anchor=MSO_ANCHOR.MIDDLE)
    cv.text("", 1.1, 2.2, W - 2.2, 2.7, 36, runs=runs, anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.CENTER, font=FONT)
    if ex.get("result"):
        cv.text(ex["result"], 1.1, 5.35, W - 2.2, 1.4, SIZE["body"], align=PP_ALIGN.CENTER, color="4A4844")


def layout_quote(cv, s, deck, img):
    cv.new()
    if img:
        cv.picture(img, 0, 0, W, H)
        cv.box(0.7, 0.8, W - 1.4, H - 1.6, CREAM, alpha=0.9, radius=0.35)
    cv.band()
    cv.text("«", 0.9, 0.7, 1.0, 1.2, 80, color=cv.color, font=DISPLAY, bold=True)
    cv.text(s.get("takeaway", ""), 1.4, 1.3, W - 2.8, 4.6, 26, anchor=MSO_ANCHOR.MIDDLE, line_spacing=1.25)
    if s.get("caption"):
        cv.text(s["caption"], 1.4, H - 1.55, W - 2.8, 0.6, SIZE["label"] + 2, color="6B6863", align=PP_ALIGN.RIGHT)


def layout_summary(cv, s, deck, img):
    cv.new()
    cv.band()
    heading(cv, s, w=W - 4.0)
    items = (s.get("items") or [])[:3]
    for i, item in enumerate(items):
        y = 1.8 + i * 1.75
        color = ACCENTS[i % len(ACCENTS)]
        cv.box(0.7, y, W - 4.3, 1.5, tint(color, 0.16), radius=0.3)
        cv.badge("✓", 0.95, y + 0.35, 0.8, color)
        cv.text(_item_title(item), 2.0, y, W - 5.8, 1.5, SIZE["card_title"], anchor=MSO_ANCHOR.MIDDLE, bold=True)
    cv.mascot(s.get("mood", "joy"), W - 3.4, 2.6, 2.8)


DRAW = {name: globals()[f"layout_{name}"] for name in LAYOUTS}


# ---- Checks (brand book + lesson rules) ----
def check(deck: dict, images: Path | None) -> list[str]:
    issues = []
    slides = deck.get("slides", [])
    if not deck.get("title"):
        issues.append("Немає назви уроку (title).")
    if not 6 <= len(slides) <= 60:
        issues.append(f"Слайдів {len(slides)}: урок на 15–20 хв має 32–48 коротких слайдів (мінімум 6).")
    banned = re.compile(r"урок\s*№?\s*\d|§|параграф|с\.\s*\d|сторінк\w*\s*\d|підручник", re.I)
    pictures = 0
    for n, s in enumerate(slides, 1):
        lay = s.get("layout")
        if lay not in LAYOUTS:
            issues.append(f"Слайд {n}: невідомий layout «{lay}». Можна: {', '.join(sorted(LAYOUTS))}.")
            continue
        if len(s.get("heading", "")) > 50:
            issues.append(f"Слайд {n}: заголовок довший за 50 символів.")
        take = s.get("takeaway", "")
        if lay != "quote" and (len(take) > 90 or len(take.split()) > 12):
            issues.append(f"Слайд {n}: на екрані понад 12 слів ({len(take.split())}). Решту має сказати голос.")
        voice = s.get("narration", "").strip()
        words = len(voice.split())
        if not voice:
            issues.append(f"Слайд {n}: немає озвучки (narration).")
        elif lay not in NO_VOICE_LIMIT and not (12 if lay in SHORT_VOICE else 25) <= words <= 80:
            issues.append(f"Слайд {n}: озвучка {words} слів (норма 35–70). Розбий думку на 2 слайди або додай приклад.")
        if re.search(r"[%№&=+/\\()\[\]*#→]|\d", voice) and lay != "code":
            issues.append(f"Слайд {n}: в озвучці є цифри чи символи (%, №, дужки, стрілки). Пиши словами.")
        for field in ("heading", "takeaway", "narration", "caption"):
            if banned.search(s.get(field, "")):
                issues.append(f"Слайд {n}: «{field}» згадує номер уроку, параграф, сторінку чи підручник (D-173).")
        if s.get("image"):
            pictures += 1
            if images and not (images / s["image"]).exists():
                issues.append(f"Слайд {n}: картинки «{s['image']}» немає в папці {images}.")
        elif lay in {"picture", "side"}:
            issues.append(f"Слайд {n}: макет «{lay}» без картинки (image).")
        if lay in {"cards", "steps", "summary"} and not s.get("items"):
            issues.append(f"Слайд {n}: макет «{lay}» без пунктів (items).")
        if lay == "compare" and len(s.get("items") or []) != 2:
            issues.append(f"Слайд {n}: порівняння потребує рівно 2 пункти (items).")
        if lay in {"code", "text_example"} and not (s.get("example") or {}).get("source"):
            issues.append(f"Слайд {n}: приклад без тексту (example.source).")
    questions = sum(1 for s in slides if s.get("layout") == "question")
    if len(slides) >= 8 and questions < len(slides) // 5:
        issues.append(f"Питань до дитини {questions}: потрібне питання кожні 3–4 слайди.")
    mascots = sum(1 for s in slides if s.get("layout") in {"cover", "question", "summary"})
    if slides and mascots > len(slides) / 3 + 1:
        issues.append("Вогник на понад третині слайдів (максимум 1 з 3).")
    if slides and pictures < len(slides) / 3:
        issues.append(f"Картинок лише {pictures} на {len(slides)} слайдів: урок має бути яскравим (фото, карти, ілюстрації).")
    return issues


def build(deck: dict, images: Path | None, out: Path) -> None:
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(W), Inches(H)
    cv = Canvas(prs, subject_color(deck.get("subject", "")))
    for s in deck["slides"]:
        img = (images / s["image"]) if images and s.get("image") and (images / s["image"]).exists() else None
        DRAW[s["layout"]](cv, s, deck, img)
        notes = cv.slide.notes_slide.notes_text_frame
        notes.text = "ОЗВУЧКА: " + s.get("narration", "").strip()
    prs.core_properties.title = deck.get("title", "")
    prs.core_properties.author = "AI-TUTOR"
    prs.save(out)


EXAMPLE = {
    "title": "Як греки вигадали Олімпійські ігри",
    "subject": "Історія",
    "grade": "6 клас",
    "promise": ["чому ігри проводили в Олімпії", "хто міг стати олімпійцем", "що отримував переможець"],
    "slides": [
        {"layout": "cover", "image": "slide-01.jpg", "mood": "wow",
         "narration": "За ці хвилини ти дізнаєшся, чому ігри проводили саме в Олімпії, хто міг стати олімпійцем і що отримував переможець."},
        {"layout": "picture", "image": "slide-02.jpg", "heading": "Стадіон, якому майже три тисячі років",
         "takeaway": "Тут бігали ще давні греки", "caption": "Стадіон в Олімпії, Греція",
         "narration": "Подивись на цю довгу смугу землі між пагорбами. Саме тут понад дві з половиною тисячі років тому бігали найшвидші юнаки Греції. Глядачі сиділи просто на трав'яних схилах. А як думаєш... навіщо люди збиралися сюди з усіх куточків країни?"},
        {"layout": "cards", "heading": "Три правила ігор", "items": [
            {"title": "Мир", "note": "війни зупиняли на час ігор"},
            {"title": "Чесність", "note": "атлети давали клятву"},
            {"title": "Слава", "note": "переможця шанувало все місто"}],
         "narration": "У давніх ігор було три головні правила. Перше: на час змагань у Греції оголошували мир, щоб атлети й глядачі безпечно дісталися до Олімпії. Друге: кожен атлет клявся змагатися чесно. І третє: переможець приносив славу всьому своєму місту."},
        {"layout": "question", "heading": "Що отримував переможець?", "mood": "think",
         "items": ["Золоту медаль", "Оливковий вінок", "Мішок монет"],
         "narration": "А тепер питання. Що отримував переможець Олімпійських ігор? Золоту медаль, оливковий вінок чи мішок монет?.. Подумай секунду... Відповідь — на наступному слайді."},
        {"layout": "summary", "heading": "Забираємо з собою", "items": [
            "Ігри проводили в Олімпії на честь Зевса", "На час ігор зупиняли війни", "Переможець отримував оливковий вінок"],
         "narration": "Отже, що ми забираємо з собою? Ігри проводили в Олімпії на честь Зевса. На час змагань у Греції наставав мир. А переможець отримував простий оливковий вінок, але славу на все життя."},
    ],
}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("plan", nargs="?", help="lesson plan JSON")
    ap.add_argument("--images", help="folder with the slide pictures (file names as in plan image fields)")
    ap.add_argument("--out", default="lesson.pptx")
    ap.add_argument("--example", action="store_true", help="print a sample plan and exit")
    ap.add_argument("--check-only", action="store_true", help="only list problems, build nothing")
    args = ap.parse_args()
    if args.example:
        json.dump(EXAMPLE, sys.stdout, ensure_ascii=False, indent=2)
        return 0
    if not args.plan:
        ap.error("потрібен файл плану (plan.json)")
    deck = json.loads(Path(args.plan).read_text(encoding="utf-8"))
    images = Path(args.images) if args.images else None
    issues = check(deck, images)
    for issue in issues:
        print("⚠", issue)
    if args.check_only:
        return 1 if issues else 0
    bad = [s for s in deck.get("slides", []) if s.get("layout") not in LAYOUTS]
    if bad:
        print("Збірку зупинено: виправ невідомі макети.")
        return 2
    build(deck, images, Path(args.out))
    print(f"Готово: {args.out} ({len(deck['slides'])} слайдів, проблем: {len(issues)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
