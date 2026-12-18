"""Builds source.txt (paste into «Власні матеріали» of the course form) from cases.json.

Run from the repo root: python docs/chatgpt-middle/make_source.py
"""
import json
from pathlib import Path

here = Path(__file__).parent
cases = json.loads((here / "cases.json").read_text(encoding="utf-8"))
out = ["ChatGPT Middle. Точні матеріали модулів. Тримайся цих умов, чисел і реплік дослівно. Розбір після паузи показуй лише після практики.", ""]
for c in cases:
    out += [f"Модуль {c['module']}. {c['title']}", f"Мета: {c['goal']}.", f"Можливість ChatGPT: {c['feature']}", f"Умова: {c['input']}"]
    out += [f"Ви ({i}): {p}" for i, p in enumerate(c["prompts"], 1)]
    out += [f"Типова помилка для першого слайда: {c['risk']}.", f"Практика слухача: {c['practice']}", f"Розбір після паузи: {c['key']}."]
    out += [f"Самоперевірка: {q}" for q in c["checks"]]
    out.append("")
text = "\n".join(out)
assert len(text) <= 40000, len(text)
(here / "source.txt").write_text(text, encoding="utf-8")
print(len(text), "chars")
