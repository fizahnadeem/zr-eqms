# Name stripping and Arabic OCR: measurements (phase 11, slice 2)

Both run on synthetic data only. Every name below is invented.

## Name stripping (rule 3.5)

`worker/parsing/text.py` removes identifiers before text is stored or sent to a model. Phase 11 adds two rule-based passes to the existing shapes (emails, phones, ID and account numbers, names after a title):

- **Labelled lines**: the rest of a line after a label that introduces a person:
  - English: "Prepared by:", "Approved by:", "Reviewed by -", "Name:", "Course instructor:", "Chairperson:", "Minute taker:", "Signature:" and similar;
  - Arabic: "إعداد:", "اعتماد:", "راجعه:", "الاسم:", "مدرس المقرر:", "أمين السر:", "التوقيع:" and similar.

  The value is replaced only if it looks like a person's name. For English that means one to five capitalised words. For Arabic it means one to five Arabic words. The value must have no digits and no word that names a body: council, committee, board, department, office, مجلس, لجنة, قسم, عمادة and so on. "Approved by: Academic Council" stays. Text after the name (", on 12 May", "بتاريخ …") stays.
- **Signature blocks**: a line of two to five name-like words directly above or below a signature rule (`_____`, `.....`) or a line that only says "Signature" or "التوقيع".

The AI review of 2026-12 (finding H3) found formats these rules let through. They are now covered:

- **Phones in local formats**: Gulf and Pakistani mobile and landline numbers written with spaces, dashes, dots or brackets, in Latin or Arabic-Indic digits ("050 123 4567", "055-123-4567", "(050) 1234567", "0300-123-4567", "04 123 4567", "٠٥٠ ١٢٣ ٤٥٦٧"). They become `[phone]`. A number must start with 0 and have 8 to 11 digits, so years, ranges ("2024-2025"), counts ("1,250") and course codes ("CS-101-2025") stay.
- **Grouped national ID and iqama numbers**: ten digits starting with 1 or 2, grouped by spaces or dashes ("1023 456 789", "2-345-678-901", "١٠٢٣ ٤٥٦ ٧٨٩"). They become `[id-number]`.
- **Titles in any case**: "dr.", "PROF", "Professor", "Eng.", "Sheikh", with names of up to five parts, initials and "bin"/"ibn" ("prof. Adeel Raza Khan", "Sheikh Tariq bin Saeed").
- **Arabic names after a title** (الدكتور, الدكتورة, د., الأستاذ, أ., المهندس, الشيخ …): the whole name, up to six words with بن and بنت, until a word that cannot be part of a name (بحضور, و, في, رئيس, عميد …). Before, only the first word went.
- **Long names on labelled lines**: up to seven words in English and Arabic ("Prepared by: Muhammad Ali Hassan Qureshi", "إعداد: فاطمة بنت علي بن حسن الغامدي").

### Hidden text (finding M1)

Text a reader cannot see is dropped at extraction (`worker/parsing/extract.py`), before redaction, storage or a model. That covers:

- PDF text in the invisible render mode, except the OCR layer a scanner places over its own page image;
- white or fully transparent PDF text, and PDF text under 1 pt;
- DOCX runs and paragraphs marked hidden (`w:vanish`), directly or through their style;
- hidden XLSX sheets, rows and columns.

Hidden text is the usual way to slip instructions to a model past a human reader. A quote taken from it would also send the reviewer looking for words they cannot find.

### Recall on the evaluation set

The set is `worker/evalset/redaction.py`: 39 snippets with 29 people and 8 phone or ID numbers, plus 30 words that must survive (bodies, roles, dates, figures, codes). Run it with `python -m worker.evalset.redaction`. `tests/test_parsing.py` fails if the result moves.

Since finding L4, recall is counted **per person**. A person counts as removed only when no word of their name is left (initials and "bin"/"بن" aside). Before, each listed word counted separately, so "Dr. [name] Ali" scored as half a hit. Phone and ID numbers have their own row. Measured on 2026-12-31:

| Set | People / numbers | Removed | Recall | Words that must stay | Lost | Cases with a miss |
|---|---|---|---|---|---|---|
| en | 17 | 13 | 76% | 14 | 0 | en-unlabelled, en-list |
| ar | 12 | 11 | 92% | 10 | 0 | ar-unlabelled |
| identifiers | 8 | 8 | 100% | 6 | 0 | none |

The same set scored by the rules before H3: en 11/17 (65%), ar 8/12 (67%), identifiers 1/8 (12%). No word that must stay was lost either before or after.

The English figure is lower than the old 79% because the set is harder, not because the rules got worse. The attendee list now counts as three people instead of two, and per-person counting is stricter. The set includes four people the rules are expected to miss (unlabelled names and the attendee list), so these figures are not 100% by construction. Real documents will score lower than this set, because it is built around the patterns the rules know.

### Known limits (stated honestly)

- **Names in running text are not removed** ("Ayesha Noor presented the results", "قدمت هند السبيعي النتائج"). Only names after a title, a label or next to a signature rule are found. A statistical name finder (NER) would be a new dependency and needs owner approval (rule 3.2.7).
- **Lists of attendees** ("Members present: A, B, C") are not removed.
- **A role next to a signature rule** can be taken for a name when it is two or three capitalised words with no body word, for example "Director QEC". That over-redacts; it never leaks.
- **Phones and IDs in other formats**: international numbers are caught by the "+" rule; a phone written without its leading 0 and with no "+" ("50 123 4567") is not. Passport numbers and other countries' ID formats are not covered.
- **Unusual name spellings** fail the shape test: all-capitals English names ("SANA IQBAL") and names with digits.
- **Arabic names with prefixes** separated by spaces are handled as words; transliterated Arabic names in Latin script follow the English rules.
- **Scanned pages** are redacted after OCR, so an OCR error in the label ("Prepaied by") defeats the label rule.

Before real data, an Arabic and an English reader should check redaction on real-looking documents (pilot checklist).

## Arabic OCR: fast or best Tesseract model

The worker image uses Debian's `tesseract-ocr-ara`, the fast integer model (1.4 MB). The `tessdata_best` model (`ara.traineddata`, tag 4.1.0, 12.6 MB, SHA-256 `ab9d157d…5896`) was tried on 2026-12-09 in the worker dev image (Tesseract 5.5.0).

| Input | Fast model | Best model |
|---|---|---|
| Synthetic Arabic scan, through the full pipeline (`extract_pages`) | 0.867 | 0.883 |
| The same page, 200 dpi, straight to `ocr_image` | 0.972 | 0.982 |
| The same page degraded (150 dpi, Gaussian blur 0.8) | 0.996 | 0.986 |
| Pipeline time for the page | 1.7 s | 1.2 s |
| Tesseract peak memory (RSS) | under 100 MiB | under 100 MiB |

Similarity is `difflib.SequenceMatcher` against the source text, as in `test_ocr_character_accuracy`.

**Decision: keep the fast model.** The best model helps on two inputs by 1 to 2 points and is worse on the degraded one, which is within noise for a single synthetic page. Both fit the worker memory limit easily. It would add a 12.6 MB download from outside Debian to every worker build. That is not worth it without a clearer gain.

Re-measure with real-looking scans (stamps, handwriting, photocopies) before the pilot. If the best model then wins clearly, add it to `worker/Dockerfile`, pinned by tag and SHA-256, and set `TESSDATA_PREFIX`.
