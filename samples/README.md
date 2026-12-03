# Samples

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

Regenerate with the worker dev image (fonts and shaping are installed there):

```sh
docker build --target dev -t eqms-worker-dev worker
docker run --rm -v "$PWD/samples/evidence:/out" eqms-worker-dev python -m tests.make_samples /out
```
