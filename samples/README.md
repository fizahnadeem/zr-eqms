# Samples

How to use them in a local walkthrough, role by role: [docs/LOCAL_TEST_GUIDE.md](../docs/LOCAL_TEST_GUIDE.md).

Synthetic files for the demo and the stack checks (rule 3.2.1: no real data). Everything here is invented,
including "Al Noor University (sample)" and its contact details, which exist to show identifier stripping.

| File | Language | How text is read |
|---|---|---|
| `evidence/en-policy.pdf` | English | PDF text layer; contains a sample email, phone and CNIC that must be stripped |
| `evidence/ar-minutes.pdf` | Arabic | PDF text layer (shaped Arabic) |
| `evidence/en-scan.png` | English | OCR |
| `evidence/ar-scan.pdf` | Arabic | OCR of a scanned page inside a PDF |
| `evidence/mixed-syllabus.docx` | English and Arabic | DOCX paragraphs and table |
| `evidence/kpi-dataset.xlsx` | English and Arabic | XLSX cells |

| File | What it is |
|---|---|
| `outcomes/program.json` | A sample programme: 2 PEOs, 3 PLOs, 2 course offerings, 5 CLOs and their CLO-to-PLO weights (import format in `docs/features/outcomes.md`). `seed-demo` imports it. |
| `outcomes/marks-cs101.csv`, `outcomes/marks-cs201.csv` | Marks for the two courses, invented student IDs. Imported, they reproduce the hand-checked numbers in `docs/evaluation/attainment-worked-example.md` (phase 7 exit test). |

Regenerate with the worker dev image (fonts and shaping are installed there):

```sh
docker build --target dev -t eqms-worker-dev worker
docker run --rm -v "$PWD/samples/evidence:/out" eqms-worker-dev python -m tests.make_samples /out
```
