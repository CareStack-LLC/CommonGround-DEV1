"""PDF templates must not fetch fonts over the network (agreement PDFs took
11-23 s waiting on fonts.googleapis.com). Fonts are bundled locally."""

import re
from pathlib import Path

REPORTS = Path(__file__).resolve().parents[2] / "app" / "templates" / "reports"


def test_report_templates_have_no_remote_fonts():
    for path in REPORTS.rglob("*"):
        if path.suffix in {".html", ".css"}:
            text = path.read_text()
            assert "fonts.googleapis.com/css" not in text and "fonts.gstatic.com" not in text.replace(
                "fonts.googleapis.com (11-23 s)", ""), path


def test_bundled_font_files_exist():
    css = (REPORTS / "base" / "_fonts.css").read_text()
    urls = re.findall(r"url\('([^']+)'\)", css)
    assert urls
    for rel in urls:
        assert (REPORTS / rel).is_file(), rel
    assert "_fonts.css" in (REPORTS / "base" / "_base.html").read_text()


def test_renderers_resolve_relative_urls_inside_template_dir():
    root = Path(__file__).resolve().parents[2] / "app" / "services"
    for f in (root / "agreement_pdf_generator.py", root / "reports" / "parent_report_service.py"):
        assert 'base_url=str(TEMPLATE_DIR) + "/"' in f.read_text(), f
