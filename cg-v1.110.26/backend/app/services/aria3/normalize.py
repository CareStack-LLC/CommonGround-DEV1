"""Undo the common ways people dodge word filters, so patterns see the real words.

Patterns run on BOTH the original text and the normalised text; normalising is
only ever used to find more matches, never to change what is stored or shown.
"""
from __future__ import annotations

import re
import unicodedata

_ZERO_WIDTH = re.compile("[​-‏⁠﻿­]")

# Digits/symbols used as letters ("st00pid", "k1ll", "$hit", "b!tch").
_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t",
                       "@": "a", "$": "s", "!": "i", "|": "l", "+": "t"})

# Masked swear words ("f*ck", "sh!t", "a**hole").
_MASKED = [
    (re.compile(r"\bf[\W_]{0,3}[\*#@%]+[\W_]{0,2}c?k", re.I), "fuck"),
    (re.compile(r"\bf[u\*#@%]+c?k", re.I), "fuck"),
    (re.compile(r"\bsh[\*#@%!1i]+t", re.I), "shit"),
    (re.compile(r"\bb[\*#@%!1i]+tch", re.I), "bitch"),
    (re.compile(r"\ba[\*#@%s]{2,}hole", re.I), "asshole"),
    (re.compile(r"\bd[\*#@%a]+mn", re.I), "damn"),
    (re.compile(r"\bd[\*#@%a]+m+(?=\s*it\b)", re.I), "damm"),     # "d*mmit", "d@m it"
    (re.compile(r"\bg[\*#@%]+d(?=[\s\-_]*d[\*#@%a4]+m)", re.I), "god"),  # "g*d d*mn", "g0dd@mn"
    (re.compile(r"(?<=god)([\s\-_]*)d[\*#@%4]+m", re.I), r"\1dam"),  # "godd*mn", "god d4mn"
]

# Emoji that carry meaning a filter should see.
_EMOJI = {
    "🔪": " knife ", "🗡": " knife ", "🔫": " gun ", "💣": " bomb ", "🩸": " blood ",
    "💀": " dead ", "☠": " dead ", "⚰": " coffin ", "🖕": " fuck you ",
    "🍆": " sexual emoji ", "🍑": " sexual emoji ", "💦": " sexual emoji ", "👅": " sexual emoji ",
}

# Three or more single letters split by spaces/dots/dashes: "k i l l", "k.i.l.l".
_SPACED = re.compile(r"\b(?:[a-z][\s.\-_*]{1,2}){2,}[a-z]\b", re.I)
# Letters repeated three or more times: "kiiiill" -> "kill".
_REPEATS = re.compile(r"([a-z])\1{2,}", re.I)


def normalize(text: str) -> str:
    """Return a lower-cased, de-obfuscated copy of ``text`` for pattern matching."""
    if not text:
        return ""
    t = unicodedata.normalize("NFKC", text)      # full-width / styled letters -> plain
    t = _ZERO_WIDTH.sub("", t)
    for emoji, word in _EMOJI.items():
        t = t.replace(emoji, word)
    t = t.lower()
    for rx, word in _MASKED:
        t = rx.sub(word, t)
    # Leet only inside words that also contain letters, so "3pm" and "$4,000" stay.
    t = re.sub(r"[a-z0-9@$!|+]*[a-z][a-z0-9@$!|+]*",
               lambda m: m.group(0).translate(_LEET) if re.search(r"[a-z]", m.group(0)) and re.search(r"[0-9@$!|+]", m.group(0)) else m.group(0), t)
    t = _SPACED.sub(lambda m: re.sub(r"[\s.\-_*]", "", m.group(0)), t)
    t = _REPEATS.sub(r"\1", t)
    t = re.sub(r"[ \t]+", " ", t)
    return t.strip()
