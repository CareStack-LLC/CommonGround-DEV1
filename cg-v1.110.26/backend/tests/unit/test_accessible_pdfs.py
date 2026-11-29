"""Generated PDFs are tagged PDF/UA (structure, language, reading order)."""

import io

from tests.security import _fixtures  # noqa: F401

from app.services.reports.parent_report_service import ParentReportService


def test_report_pdfs_are_tagged():
    svc = ParentReportService.__new__(ParentReportService)
    html = '<html lang="en"><head><title>Parenting time report</title></head><body><h1>Report</h1></body></html>'
    pdf_bytes, digest = svc._html_to_pdf(html)
    from pypdf import PdfReader

    root = PdfReader(io.BytesIO(pdf_bytes)).trailer["/Root"]
    assert "/StructTreeRoot" in root and "/MarkInfo" in root
    assert root.get("/Lang") == "en"
