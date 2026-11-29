#!/usr/bin/env python3
"""Build the CommonGround print brand book.

Reads the real logo + the custom icon set from the frontend, inlines everything
into a single HTML file (docs/brand/brand-book.html), then renders it to
CommonGround-Brand-Book.pdf with WeasyPrint.

Run:  python3 docs/brand/build_brand_book.py
"""
from __future__ import annotations
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]          # cg-v1.110.26/
FE = ROOT / "frontend"
ICONS = FE / "public" / "brand" / "icons"
OUT_DIR = Path(__file__).resolve().parent            # docs/brand/
HTML = OUT_DIR / "brand-book.html"
PDF = OUT_DIR / "CommonGround-Brand-Book.pdf"

# AA shades: every word, link and button fill on a light surface.
SAGE, SAGE_DARK, SLATE, AMBER, AMBER_DARK = "#1C735B", "#16614C", "#2D6A8F", "#A04A0A", "#7F3A0C"
NAVY, MUTED, SOFT, BORDER = "#1E3A4A", "#4E6775", "#F4F8F7", "#D6ECE8"
# Bright hues: logo, illustration, charts, dark surfaces. Never text on white.
TEAL, GOLD, SKY = "#3DAA8A", "#F5A623", "#4BA8C8"
BLUE = SLATE
ERROR = "#C53030"

FONT_DIR = OUT_DIR / "fonts"
# Local OFL TTFs win when present (offline builds); otherwise Google Fonts CSS.
LOCAL_FONTS = [
    ("Fraunces", "Fraunces.ttf"),
    ("Atkinson Hyperlegible Next", "AtkinsonHyperlegibleNext.ttf"),
    ("Andika", "Andika-Regular.ttf"),
    ("DM Mono", "DMMono-Regular.ttf"),
]


def font_css() -> str:
    faces = [
        f"@font-face {{ font-family:'{fam}'; src:url('fonts/{file}'); }}"
        for fam, file in LOCAL_FONTS if (FONT_DIR / file).exists()
    ]
    if len(faces) == len(LOCAL_FONTS):
        return "<style>" + "\n".join(faces) + "</style>"
    return ('<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600'
            '&family=Atkinson+Hyperlegible+Next:wght@400;600;700&family=Andika:wght@400;700'
            '&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet">')


def svg(name: str) -> str:
    return (ICONS / f"{name}.svg").read_text().strip()


LOGO = (FE / "app" / "icon.svg").read_text().strip()

ICON_GROUPS = [
    ("Brand", [("logo-glyph", "Mark"), ("parents", "Parents"), ("child", "Child"),
               ("mycircle", "My Circle"), ("heart", "Care"), ("handshake", "Collaboration")]),
    ("Features", [("aria", "ARIA"), ("timebridge", "TimeBridge"), ("clearfund", "ClearFund"),
                  ("kidcoms", "KidComs"), ("kidspace", "KidSpace"), ("safespace", "SafeSpace"),
                  ("freshstart", "FreshStart"), ("agreement", "Agreement"), ("exchange", "Exchange"),
                  ("familyfile", "Family Files"), ("schedule", "Schedule"), ("custody", "Custody"),
                  ("wallet", "Child Wallet")]),
    ("Portals", [("professional", "Professional"), ("court", "Court"),
                 ("compliance", "Compliance"), ("export", "Court Export")]),
    ("UI", [("messages", "Messages"), ("video-call", "Video Call"), ("checkin", "GPS Check-in"),
            ("notifications", "Notifications"), ("settings", "Settings"), ("security", "Security"),
            ("privacy", "Privacy")]),
]

CORE = [
    (SAGE, "Kitchen-Table Sage", "--primary · --cg-sage", "Buttons, links, \u201cyours\u201d. White on it 5.8:1", "#fff"),
    (SAGE_DARK, "Deep Sage", "--cg-sage-dark", "Hover and pressed primary", "#fff"),
    (SLATE, "Harbour Slate", "--secondary · --cg-slate", "Information, secondary links", "#fff"),
    (AMBER, "Ember Amber", "--cg-amber", "Warnings. Text-safe on white", "#fff"),
    (NAVY, "Ink Navy", "--foreground", "All body and heading text", "#fff"),
    (MUTED, "Weathered Blue-Grey", "--muted-foreground", "Secondary text. 6:1 on white", "#fff"),
]
SUPPORT = [(TEAL, "Bright Sage"), (GOLD, "Lantern Gold"), (SKY, "Sky Blue"),
           ("#E8F4F0", "Sage wash"), ("#E0EFF8", "Slate wash"), ("#FEF7ED", "Amber wash")]
STATUS = [(SAGE, "Success", "#fff"), (AMBER, "Warning", "#fff"),
          (ERROR, "Error", "#fff"), (SLATE, "Info", "#fff")]
SCALE = [("Display", "60", "Fraunces · heroes"), ("Headline", "40", "Fraunces · page titles"),
         ("Title", "20", "Atkinson 600 · cards, dialogs"), ("Body", "17", "Atkinson · marketing body"),
         ("Kid", "18", "Andika · KidSpace"), ("Label", "14", "Atkinson 600 · the floor")]
SERIF_ROLES = {"Display", "Headline"}


def core_html() -> str:
    cells = ""
    for hex_, name, tok, note, ink in CORE:
        cells += f"""<div class="swatch"><div class="chip" style="background:{hex_};color:{ink}">
        <span class="mono">{hex_}</span></div><div class="meta"><b>{name}</b>
        <span class="mono tokv">{tok}</span><span class="note">{note}</span></div></div>"""
    return cells


def support_html() -> str:
    out = ""
    for hex_, name in SUPPORT:
        out += f"""<div class="mini"><div class="minichip" style="background:{hex_}"></div>
        <b>{name}</b><span class="mono">{hex_}</span></div>"""
    return out


def status_html() -> str:
    out = ""
    for hex_, name, ink in STATUS:
        out += f"""<div class="statuschip" style="background:{hex_};color:{ink}">
        <span>{name}</span><span class="mono">{hex_}</span></div>"""
    return out


def scale_html() -> str:
    out = ""
    for tok, px, use in SCALE:
        out += f"""<div class="scalerow"><span class="tok">{tok}</span>
        <span class="mono px">{px}px</span>
        <span class="spec {'serif' if tok in SERIF_ROLES else 'kid' if tok == 'Kid' else ''}"
          style="font-size:{min(int(px), 40)}px">{use}</span></div>"""
    return out


def icons_html() -> str:
    out = ""
    for title, items in ICON_GROUPS:
        cells = ""
        for name, label in items:
            cells += f'<div class="icell">{svg(name)}<span>{label}</span></div>'
        out += f'<div class="igroup"><h4>{title}</h4><div class="igrid">{cells}</div></div>'
    return out


CSS = f"""
@page {{ size: Letter; margin: 0; }}
* {{ box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
html,body {{ margin:0; padding:0; font-family:'Atkinson Hyperlegible Next',system-ui,sans-serif; color:{NAVY}; }}
.page {{ width:8.5in; height:11in; padding:0.75in 0.85in; page-break-after:always;
  position:relative; overflow:hidden; background:{SOFT}; }}
.page:last-child {{ page-break-after:auto; }}
.serif {{ font-family:'Fraunces',Georgia,serif; font-variation-settings:'SOFT' 50; font-weight:400; }}
.eyebrow {{ font-size:11px; font-weight:600; letter-spacing:.18em; text-transform:uppercase;
  color:{SAGE}; margin:0 0 6px; }}
h2.title {{ font-family:'Fraunces',Georgia,serif; font-variation-settings:'SOFT' 50; font-size:34px; margin:0 0 26px;
  font-weight:400; line-height:1.1; }}
h4 {{ font-size:11px; letter-spacing:.08em; text-transform:uppercase; color:{MUTED};
  margin:22px 0 12px; }}
.footer {{ position:absolute; bottom:0.5in; left:0.85in; right:0.85in; display:flex;
  justify-content:space-between; font-size:10px; color:{MUTED};
  border-top:1px solid {'#D6ECE8'}; padding-top:8px; }}

/* Cover */
.cover {{ display:flex; flex-direction:column; align-items:center; justify-content:center;
  text-align:center; height:11in; padding:0; background:{SOFT}; }}
.cover .logobox {{ width:150px; height:150px; border-radius:34px; background:#fff;
  box-shadow:0 2px 10px rgba(0,0,0,.06); display:flex; align-items:center; justify-content:center;
  margin-bottom:38px; }}
.cover .logobox svg {{ width:118px; height:118px; }}
.cover h1 {{ font-family:'Fraunces',Georgia,serif; font-variation-settings:'SOFT' 50; font-weight:400; font-size:52px;
  margin:0 0 18px; line-height:1.05; }}
.cover p {{ max-width:5in; font-size:16px; line-height:1.6; color:{MUTED}; margin:0 0 30px; }}
.pills {{ display:flex; gap:10px; }}
.pill {{ font-size:12px; font-weight:600; padding:6px 15px; border-radius:99px; }}

/* Logo page */
.markbig {{ display:flex; align-items:center; justify-content:center; height:2.4in;
  background:#fff; border:1px solid #D6ECE8; border-radius:20px; margin-bottom:22px; }}
.markbig svg {{ width:170px; height:170px; }}
.cols {{ display:flex; gap:18px; }}
.card {{ flex:1; background:#fff; border:1px solid #D6ECE8; border-radius:16px; padding:20px; }}
.card b.h {{ display:block; font-size:14px; margin-bottom:10px; }}
.card ul {{ margin:0; padding-left:16px; }}
.card li {{ font-size:12.5px; line-height:1.7; color:{MUTED}; }}
.dot {{ display:inline-block; width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:middle; }}

/* Color */
.swatchgrid {{ display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }}
.swatch {{ border:1px solid #D6ECE8; border-radius:14px; overflow:hidden; background:#fff; }}
.chip {{ height:74px; display:flex; align-items:flex-end; padding:8px; }}
.meta {{ padding:8px 10px; }}
.meta b {{ font-size:13px; }} .meta .tokv {{ display:block; font-size:10px; color:{MUTED}; }}
.meta .note {{ display:block; font-size:11px; color:{MUTED}; margin-top:2px; }}
.mono {{ font-family:'DM Mono',ui-monospace,monospace; font-size:11px; }}
.lower {{ display:flex; gap:22px; margin-top:22px; }}
.lower > div {{ flex:1; }}
.minis {{ display:grid; grid-template-columns:repeat(3,1fr); gap:10px; }}
.mini {{ border:1px solid #D6ECE8; border-radius:12px; padding:8px; background:#fff; }}
.minichip {{ height:34px; border-radius:8px; }} .mini b {{ font-size:11.5px; display:block; margin-top:6px; }}
.mini .mono {{ font-size:10px; color:{MUTED}; }}
.statuschips {{ display:grid; grid-template-columns:repeat(2,1fr); gap:10px; }}
.statuschip {{ display:flex; justify-content:space-between; align-items:center; padding:11px 14px;
  border-radius:12px; font-size:13px; font-weight:600; }}

/* Type */
.typecard {{ background:#fff; border:1px solid #D6ECE8; border-radius:16px; padding:24px; margin-bottom:18px; }}
.typecard .disp {{ font-family:'Fraunces',Georgia,serif; font-variation-settings:'SOFT' 50; font-size:40px; line-height:1.1; margin:6px 0 18px; }}
.typecard .body {{ font-size:17px; line-height:1.6; color:{MUTED}; }}
.typecard .money {{ font-family:'DM Mono',monospace; font-size:15px; color:{SLATE}; margin-top:14px; }}
.kid {{ font-family:'Andika','Atkinson Hyperlegible Next',sans-serif; }}
.typecard .kidline {{ font-family:'Andika',sans-serif; font-size:18px; margin:4px 0 16px; }}
.rule {{ font-size:11.5px; line-height:1.6; color:{MUTED}; margin:10px 0 0; }}
.darkstrip {{ margin-top:12px; background:{NAVY}; border-radius:12px; padding:12px 14px; font-size:12px; }}
.voicegrid {{ display:grid; grid-template-columns:repeat(2,1fr); gap:12px; }}
.vcard {{ background:#fff; border:1px solid {BORDER}; border-radius:14px; padding:14px; }}
.vcard b {{ font-size:14px; }} .vcard p {{ font-size:12px; line-height:1.55; color:{MUTED}; margin:4px 0 8px; }}
.vcard .say {{ background:{SOFT}; border-radius:8px; padding:8px 10px; font-size:12px; color:{NAVY}; }}
.vrules li {{ font-size:12px; line-height:1.65; color:{NAVY}; margin-bottom:3px; }}
.scalerow {{ display:flex; align-items:baseline; gap:16px; padding:5px 0; border-bottom:1px solid #EEF6F4; }}
.scalerow .tok {{ width:62px; font-size:11px; font-weight:600; color:{MUTED}; }} .scalerow .px {{ width:44px; color:{MUTED}; }}
.scalerow .spec {{ line-height:1.15; }}

/* Icons */
.igroup {{ margin-bottom:6px; }}
.igrid {{ display:grid; grid-template-columns:repeat(6,1fr); gap:9px; }}
.icell {{ border:1px solid #D6ECE8; border-radius:14px; background:#fff; padding:12px 6px;
  display:flex; flex-direction:column; align-items:center; gap:7px; }}
.icell svg {{ width:32px; height:32px; }}
.icell span {{ font-size:9.5px; color:{MUTED}; text-align:center; line-height:1.1; }}

/* Imagery */
.principles li {{ font-size:13px; line-height:1.7; color:{MUTED}; margin-bottom:6px; }}
.suffix {{ background:#fff; border:1px solid #D6ECE8; border-radius:16px; padding:18px; }}
.suffix .q {{ font-style:italic; font-size:12.5px; line-height:1.6; color:{MUTED};
  background:{SOFT}; border-radius:10px; padding:14px; }}
.dodont {{ display:flex; gap:16px; margin-top:16px; }}
.dodont > div {{ flex:1; background:#fff; border:1px solid #D6ECE8; border-radius:14px; padding:14px; }}
.dodont h5 {{ margin:0 0 8px; font-size:12px; }} .do h5 {{ color:{SAGE}; }} .dont h5 {{ color:#C53030; }}
.dodont li {{ font-size:11.5px; line-height:1.6; color:{MUTED}; }}
"""

HTML_DOC = f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>CommonGround Brand Book</title>
{font_css()}
<style>{CSS}</style></head><body>

<!-- COVER -->
<section class="page cover">
  <div class="logobox">{LOGO}</div>
  <h1>CommonGround<br>Brand Book</h1>
  <p>Quietly modern. Emotionally safe. Court-credible. Every color, image, and
  icon exists to lower the temperature for families in conflict.</p>
  <div class="pills">
    <span class="pill" style="background:#E8F4F0;color:{SAGE_DARK}">Version 2.0</span>
    <span class="pill" style="background:#E0EFF8;color:{SLATE}">November 2026</span>
    <span class="pill" style="background:#FEF7ED;color:{AMBER_DARK}">WCAG 2.1 AA</span>
  </div>
</section>

<!-- LOGO -->
<section class="page">
  <p class="eyebrow">Identity</p><h2 class="title">The logo is a family</h2>
  <div class="markbig">{LOGO}</div>
  <div class="cols">
    <div class="card"><b class="h">Anatomy</b>
      <p style="font-size:12.5px;line-height:1.7;color:{MUTED};margin:0">
      <span class="dot" style="background:{TEAL}"></span>Parent A (bright sage) &amp;
      <span class="dot" style="background:{SLATE}"></span>Parent B (slate blue),
      each a head with a soft smile. Held together by a
      <span class="dot" style="background:{GOLD}"></span>gold arch above their
      <span class="dot" style="background:{GOLD}"></span>child. The two-tone <i>is</i>
      the meaning — two people, held together by what they're raising.</p></div>
    <div class="card"><b class="h">Clear space &amp; size</b>
      <ul><li>Keep ¼-mark clear space on all sides</li>
      <li>Min 24px glyph · 32px full icon</li>
      <li>Rounded-square on Soft White {SOFT}</li>
      <li>Scale uniformly only</li></ul></div>
    <div class="card"><b class="h" style="color:#C53030">Don't</b>
      <ul><li>Recolor the parents to one hue</li>
      <li>Make the arch/child anything but Lantern Gold</li>
      <li>Add gradients, bevels, glassmorphism</li>
      <li>Rotate, skew, or stretch</li></ul></div>
  </div>
  <div class="footer"><span>CommonGround Brand Book</span><span>01 · Logo</span></div>
</section>

<!-- COLOR -->
<section class="page">
  <p class="eyebrow">Color</p><h2 class="title">Dark shades carry words</h2>
  <p class="rule" style="margin:-16px 0 16px;max-width:6in">WCAG 2.1 AA is the floor. Text, links and
  button fills use these AA shades. Sage means \u201cgo / yours\u201d, slate means information, amber
  means \u201cneeds attention\u201d, never \u201cthe other parent is wrong\u201d.</p>
  <div class="swatchgrid">{core_html()}</div>
  <div class="lower">
    <div><h4>Bright hues &amp; washes</h4><div class="minis">{support_html()}</div>
      <p class="rule">Bright Sage, Lantern Gold and Sky Blue are decoration only: logo, illustration,
      charts, dark surfaces. Never text on white, never behind white text.</p>
      <div class="darkstrip"><span style="color:{TEAL};font-weight:600">Bright Sage</span> ·
      <span style="color:{GOLD};font-weight:600">Lantern Gold</span>
      <span style="color:#fff"> on Ink Navy: add <span class="mono">.surface-dark</span></span></div></div>
    <div><h4>Status: always with a word or icon</h4><div class="statuschips">{status_html()}</div>
      <p class="rule">Red is for system failures and safety only. Never colour the other parent\u2019s
      actions red or amber to imply fault.</p></div>
  </div>
  <div class="footer"><span>CommonGround Brand Book</span><span>02 · Color</span></div>
</section>

<!-- TYPE -->
<section class="page">
  <p class="eyebrow">Typography</p><h2 class="title">Readable under stress</h2>
  <div class="typecard">
    <p class="eyebrow" style="color:{MUTED}">Fraunces · headings</p>
    <div class="disp">The calm way to co-parent</div>
    <p class="eyebrow" style="color:{MUTED}">Atkinson Hyperlegible Next · body and UI, 17px, 1.6</p>
    <p class="body">Designed for low-vision readers. Our readers are often tired and on edge,
    reading on a phone at a handoff. Short sentences. Plain language.</p>
    <p class="eyebrow" style="color:{MUTED};margin-top:16px">Andika · KidSpace, 18px minimum</p>
    <p class="kidline">Your call is ready! Tap to say hi.</p>
    <p class="eyebrow" style="color:{MUTED}">DM Mono · amounts, codes, times</p>
    <p class="money" style="margin-top:4px">$1,240.00 · custody 57% / 43% · Fri 5:00 PM</p>
  </div>
  <h4>Hierarchy</h4>{scale_html()}
  <p class="rule">Nothing anyone must read is smaller than 14px. Components use
  <span class="mono">var(--font-serif)</span>, <span class="mono">var(--font-sans)</span>,
  <span class="mono">var(--font-kid-body)</span>, <span class="mono">var(--font-mono)</span>, never a font name.</p>
  <div class="footer"><span>CommonGround Brand Book</span><span>03 · Typography</span></div>
</section>

<!-- ICONS -->
<section class="page">
  <p class="eyebrow">Iconography</p><h2 class="title">A set drawn from the mark</h2>
  <p style="font-size:12.5px;line-height:1.6;color:{MUTED};margin:-14px 0 4px;max-width:5.6in">
  Duotone, brand-colored icons in the logo's rounded-line + gold-arch language — for features,
  portals, and hero moments. Keep Lucide for generic UI.</p>
  {icons_html()}
  <div class="footer"><span>CommonGround Brand Book</span><span>04 · Iconography</span></div>
</section>

<!-- IMAGERY -->
<section class="page">
  <p class="eyebrow">Imagery &amp; voice</p><h2 class="title">Real, diverse families — okay</h2>
  <div class="cols">
    <div style="flex:1">
      <ul class="principles" style="margin:0;padding-left:16px">
        <li><b>Real &amp; multicultural.</b> Diverse ages, ethnicities, family shapes — never tokenized.</li>
        <li><b>Warm natural light.</b> Soft daylight, golden hour, teal-green shadows.</li>
        <li><b>Candid, not stock-posed.</b> A laugh, a piggyback, a relieved exhale.</li>
        <li><b>Show the calm after.</b> No conflict, courtrooms, or tears.</li>
        <li><b>Light-locked &amp; clean.</b> No dark/glass, no baked-in text or logos.</li>
      </ul>
    </div>
    <div class="suffix" style="flex:1">
      <p class="eyebrow" style="color:{MUTED}">Higgsfield style suffix</p>
      <p class="q">Natural candid lifestyle photography, warm soft natural daylight, gentle
      film-like color grading with calm teal-green and warm golden tones, shallow depth of field,
      authentic and emotionally warm, hopeful reassuring mood, real diverse multicultural people,
      clean and airy, no text, no watermark, no logos, photorealistic.</p>
    </div>
  </div>
  <div class="dodont">
    <div class="do"><h5>Do</h5><ul style="margin:0;padding-left:15px">
      <li>Diverse real families, candid warmth</li><li>Soft daylight, teal/gold grade</li>
      <li>Show the calm "after"</li></ul></div>
    <div class="dont"><h5>Don't</h5><ul style="margin:0;padding-left:15px">
      <li>Generic all-one-demographic stock</li><li>Cold blue, harsh flash</li>
      <li>Fake a product UI with AI</li></ul></div>
  </div>
  <div class="footer"><span>CommonGround Brand Book · find-commonground.com</span><span>05 · Imagery</span></div>
</section>

<!-- VOICE -->
<section class="page">
  <p class="eyebrow">Voice</p><h2 class="title">Calm, plain, neutral</h2>
  <p class="rule" style="margin:-16px 0 16px;max-width:6in">We help by lowering the temperature and
  showing the next step, not by hyping. Full rules: <span class="mono">docs/brand/COPY_PLAYBOOK.md</span>.</p>
  <div class="voicegrid">
    <div class="vcard"><b>Calm</b><p>Even tone. No alarm unless something is truly urgent.</p>
      <div class="say">\u201cThe handoff was marked missed.\u201d</div></div>
    <div class="vcard"><b>Plain</b><p>8th-grade reading level, short sentences, common words.</p>
      <div class="say">\u201cWe couldn\u2019t save this. Try again.\u201d</div></div>
    <div class="vcard"><b>Neutral</b><p>Never takes a side or keeps score between parents.</p>
      <div class="say">\u201cThe other parent hasn\u2019t replied yet.\u201d</div></div>
    <div class="vcard"><b>Child-first</b><p>When it touches the kids, say so.</p>
      <div class="say">\u201cThis helps keep pickups predictable for Maya.\u201d</div></div>
  </div>
  <div class="cols" style="margin-top:18px">
    <div class="card"><b class="h">Patterns</b><ul class="vrules">
      <li><b>Buttons:</b> verb + object. \u201cApprove expense\u201d, not \u201cSubmit\u201d.</li>
      <li><b>Errors:</b> what happened, then what to do. No \u201cOops\u201d, no codes.</li>
      <li><b>People:</b> \u201cyou\u201d and \u201cthe other parent\u201d. Gender-neutral.</li>
      <li><b>KidSpace:</b> 1\u20136 words a line, a picture with every label, never shame or scare.</li>
    </ul></div>
    <div class="card"><b class="h">Honesty</b><ul class="vrules">
      <li>Never call a check-in \u201cverified\u201d unless GPS confirmed it.</li>
      <li>Show who pays what before anyone pays. \u201cPaid\u201d only when Stripe confirmed it.</li>
      <li>Never invent statistics, user counts or testimonials.</li>
      <li><b>Avoid:</b> seamless, empower, unlock, battle, ex, visitation, fake urgency.</li>
    </ul></div>
  </div>
  <div class="footer"><span>CommonGround Brand Book · find-commonground.com</span><span>06 · Voice</span></div>
</section>

</body></html>"""

HTML.write_text(HTML_DOC)
print(f"Wrote {HTML} ({len(HTML_DOC)//1024} KB)")

# Render with WeasyPrint. Uses docs/brand/fonts/*.ttf when all four are present,
# otherwise fetches the families from Google Fonts (needs network).
# Install into the backend venv: pip install weasyprint
try:
    from weasyprint import HTML as _HTML  # type: ignore
    _HTML(str(HTML), base_url=str(OUT_DIR)).write_pdf(str(PDF))
    print(f"Rendered {PDF} ({PDF.stat().st_size // 1024} KB)")
except ImportError:
    print("WeasyPrint not installed — HTML written; run inside backend venv to render PDF.")
