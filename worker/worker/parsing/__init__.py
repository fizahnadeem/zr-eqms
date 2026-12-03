"""Turning an uploaded file into clean, identifier-free text (EVD-1, rule 3.5).

extract.extract_pages() reads the file (text layer, or OCR for scans), then text.prepare() normalises it,
strips personal identifiers, detects the language and cuts it into chunks. Nothing here logs text.
"""
