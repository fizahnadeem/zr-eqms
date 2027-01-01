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

- **Phones in local formats**: Gulf and Pakistani mobile and landline numbers in Latin or Arabic-Indic digits. They become `[phone]`. Review round 2 (2027-01) narrowed the rule after it ate dates followed by a time ("01-02-2025 10:30"), zero-padded runs ("Weeks 01 02 03 04 05", "Grades: 090 085 078 092", "Version 01.02.03.04.05") and Arabic counts. A number now needs a real phone grouping: a 0 and 1 to 3 more prefix digits, then groups of 3 or 4 digits ending in a group of 4, with one consistent separator (`055-123-4567`, `050.123.4567`, `0300-1234567`, `(050) 1234567`). Groups separated only by spaces ("050 123 4567", "٠٥٠ ١٢٣ ٤٥٦٧") count only after a phone word: tel, phone, mobile, call, contact, office, fax, WhatsApp, جوال, هاتف, اتصال … A date shape never fits: its second group has two digits.
- **Grouped national ID and iqama numbers**: ten digits starting with 1 or 2. They become `[id-number]`. Groups joined by hyphens count anywhere ("2-345-678-901", "1023-456-789"). Since review round 2, groups separated by spaces count only after an ID word: ID, iqama, national ID, identity, هوية, إقامة, رقم … ("ID 1023 456 789", "رقم الهوية ١٠٢٣ ٤٥٦ ٧٨٩"). The 1-3-3-3 space form is gone: it took amounts and counts ("Budget 1 234 567 890 SAR", "1 100 200 300 students").
- **English titles**: only the dotted "dr." and "prof." match in any case ("DR.", "prof."). Dr, Professor, Mr, Mrs, Ms, Miss, Engr, Eng and Sheikh match only in proper case, so "MS Teams", "ENG 101", "MR Imaging Lab", "the PROF Scheme", "Prof Development Plan" and "students who miss" stay (review round 2). A name is at most three words, plus initials and joiners (bin, ibn, Al). It stops at a function word, a verb or a body noun: "Dr. [name] Presented The Annual Report", "Dr. [name] Quality Assurance Unit", "Mr. President" stays.
- **Arabic names after a title** (الدكتور, الدكتورة, د., الأستاذ, أ., المهندس, السيد …): since review round 2, two words by default ("أحمد علي", "محمد العتيبي"). More words are taken only through joiners (بن, بنت, ابن, آل, أبو, عبد) or a final family name with ال ("عبدالرحمن بن سعد بن محمد القحطاني", "هيا عبدالعزيز الراشد"). A word that cannot be part of a name ends it, the first word included: roles, verbs and common nouns such as رئيسة, المساعد, عرض, تقرير. So does a later word with an attached conjunction or preposition (وأعضاء, بالكلية). "الدكتور [name] عرض نتائج الاستبيان", "الدكتور [name] وأعضاء اللجنة" and "السيدة رئيسة اللجنة" now read as they should. Round 1 took up to six ordinary words.
- **Long names on labelled lines**: up to seven words in English and Arabic ("Prepared by: Muhammad Ali Hassan Qureshi", "إعداد: فاطمة بنت علي بن حسن الغامدي").

### Hidden text (finding M1)

Text a reader cannot see is dropped at extraction (`worker/parsing/extract.py`), before redaction, storage or a model. That covers:

- PDF text in the invisible render mode, except the OCR layer a scanner places over its own page image;
- white or fully transparent PDF text, and PDF text under 1 pt;
- DOCX runs and paragraphs marked hidden (`w:vanish`), directly or through their style;
- hidden XLSX sheets, rows and columns.

Hidden text is the usual way to slip instructions to a model past a human reader. A quote taken from it would also send the reviewer looking for words they cannot find.

### Recall on the evaluation set

The set is `worker/evalset/redaction.py`: 55 snippets with 37 people and 11 phone or ID numbers, plus 58 words that must survive (bodies, roles, dates, figures, amounts, codes, words that look like titles). Review round 2 added cases for each over-redaction it found; round 3 added names that are also common words (Will, Hall, Grace, Dean), Arabic names with عبد and و, Arabic outline headings, and phone and ID numbers with no context word. Run it with `python -m worker.evalset.redaction`. `tests/test_parsing.py` fails if the result moves.

Since finding L4, recall is counted **per person**. A person counts as removed only when no word of their name is left (initials and "bin"/"بن" aside). Before, each listed word counted separately, so "Dr. [name] Ali" scored as half a hit. Phone and ID numbers have their own row. Measured on 2027-01-01:

| Set | People / numbers | Removed | Recall | Words that must stay | Lost | Cases with a miss |
|---|---|---|---|---|---|---|
| en | 21 | 17 | 81% | 22 | 0 | en-unlabelled, en-list |
| ar | 16 | 15 | 94% | 18 | 0 | ar-unlabelled |
| identifiers | 11 | 11 | 100% | 18 | 0 | none |

The same set scored by earlier rules:

- **Before H3**: en 12/18, ar 10/14, identifiers 1/8. 4 words that must stay were lost.
- **Round 1 of the fix**: en 14/18, ar 13/14, identifiers 8/8, the same recall as now. But 18 words that must stay were lost: amounts, dates followed by a time, zero-padded runs, verbs and committees after an Arabic title. Round 2 keeps the recall and loses none.
- **Round 2 on the round-3 cases**: it missed Will Turner, Mr. Hall, Grace Dean, the shape-only phones and the checked ID, and read "د. المعايير المؤسسية" as a title and a name. Round 3 removes them all and keeps the outline headings.

Redaction runs before storage, so a word it removes is gone for good. That is why the over-redaction cases weigh as much as the recall.

The English figure is close to the old 79% on a harder set: the attendee list now counts as three people instead of two, and per-person counting is stricter. The set includes four people the rules are expected to miss (unlabelled names and the attendee list), so these figures are not 100% by construction. Real documents will score lower than this set, because it is built around the patterns the rules know.

### Known limits (stated honestly)

- **Names in running text are not removed** ("Ayesha Noor presented the results", "قدمت هند السبيعي النتائج"). Only names after a title, a label or next to a signature rule are found. A statistical name finder (NER) would be a new dependency and needs owner approval (rule 3.2.7).
- **Lists of attendees** ("Members present: A, B, C") are not removed.
- **Names in capitals or after an all-caps title**: since review round 2, "DR." and "PROF." with a dot still match in capitals ("DR. [name] SUBMITTED …"). Undotted all-caps titles ("MR", "MS") never match, because they are usually abbreviations.
- **Phone and ID numbers with no context word** are removed by shape since review round 3: mobiles `05X XXX XXXX` and `05X XXXXXXX`, landlines `0X XXX XXXX`, and IDs `1XXX XXX XXX` or `2XXX XXX XXX` that pass the Saudi ID check digit (Luhn). "Room 050 123 4567" is now redacted. Other space-separated runs with no phone or ID word within about 30 characters are kept, so dates, grades and amounts survive.
- **Arabic names with و**: common names that start with و (وليد, وائل, وفاء …) and any part after بن, بنت or آل keep their و since review round 3; a part starting with و that is not on that list is still read as an attached "and". عبد and أبو are joined to the next word ("عبد الله" counts as one part). A title followed by a single-word name and then an ordinary noun not on the stop list ("الدكتور أحمد خطة …") still takes the noun.
- **Three- and four-part names without a joiner**: a title takes two parts, then any بن/آل chain and a final ال word. "الدكتور أحمد حسن علي" leaves "علي"; "Dr. Mary Anne Smith Jones" leaves "Jones". Taking a third plain word would eat the role after shorter names ("د. أحمد علي رئيس القسم").
- **A title with no space before the name** in English ("Dr.Ahmed Khan") is not matched. Arabic "د.أحمد" is.
- **"د." at the start of a line** is read as an outline letter (not a title) only when the line before or after is also lettered, or when an ال word follows ("د. المعايير المؤسسية"). A lone "د. أحمد علي" line is still redacted as a name; a lone outline line "د. خطة التطوير" is kept because خطة is on the stop list of outline nouns.
- **"Eng." before a discipline** ("Eng. Software Engineering Programme") takes the first word as a name.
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
