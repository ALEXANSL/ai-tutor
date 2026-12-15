#!/usr/bin/env python3
"""Packs docs/chatgpt-kit into ZIP files for ChatGPT / Claude skills uploads (D-201).

    python docs/chatgpt-kit/make_kit.py OUT_DIR

Each skill is self-contained: the main `ai-tutor-deck` skill gets copies of the other skills'
rules in references/, `ai-tutor-brand` gets the brand book and the mascot pictures.
Also writes `chatgpt-project-files.zip` for a ChatGPT Project (when skills are not available).
"""
import re
import shutil
import sys
import zipfile
from pathlib import Path

KIT = Path(__file__).resolve().parent
SKILLS = KIT / "skills"
RULES = {"lesson-plan.md": "ai-tutor-lesson-plan", "slide-images.md": "ai-tutor-slide-images",
         "narration.md": "ai-tutor-narration", "deck-review.md": "ai-tutor-deck-review"}


def body(skill: str) -> str:
    text = (SKILLS / skill / "SKILL.md").read_text(encoding="utf-8")
    return re.sub(r"\A---\n.*?\n---\n", "", text, flags=re.S).lstrip()


def zip_dir(src: Path, dest: Path) -> None:
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(src.rglob("*")):
            if f.is_file() and "__pycache__" not in f.parts:
                z.write(f, Path(src.name) / f.relative_to(src))


def main(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    stage = out / "_stage"
    shutil.rmtree(stage, ignore_errors=True)
    shutil.copytree(SKILLS, stage)
    deck = stage / "ai-tutor-deck"
    (deck / "references").mkdir(exist_ok=True)
    shutil.copy(KIT / "brand-book.md", deck / "references" / "brand-book.md")
    for name, skill in RULES.items():
        (deck / "references" / name).write_text(body(skill), encoding="utf-8")
    brand = stage / "ai-tutor-brand"
    (brand / "references").mkdir(exist_ok=True)
    shutil.copy(KIT / "brand-book.md", brand / "references" / "brand-book.md")
    shutil.copytree(deck / "assets", brand / "assets", dirs_exist_ok=True)
    for skill in sorted(p for p in stage.iterdir() if p.is_dir()):
        zip_dir(skill, out / f"{skill.name}.zip")
    with zipfile.ZipFile(out / "chatgpt-project-files.zip", "w", zipfile.ZIP_DEFLATED) as z:
        z.write(KIT / "brand-book.md", "brand-book.md")
        for name in RULES:
            z.write(deck / "references" / name, name)
        z.write(deck / "scripts" / "build_deck.py", "build_deck.py")
        for png in sorted((deck / "assets").glob("*.png")):
            z.write(png, png.name)
    shutil.rmtree(stage)
    print("\n".join(sorted(p.name for p in out.glob("*.zip"))))


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "chatgpt-kit-out"))
