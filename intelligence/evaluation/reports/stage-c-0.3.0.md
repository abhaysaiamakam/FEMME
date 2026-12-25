MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

# Extraction evaluation

Pipeline `femme-local-doc-intelligence/0.3.0`; synthetic set seed 20261209, 8 documents per class; PyMuPDF 2.1; Tesseract 5.5.0.
Made-up documents only: these figures say nothing about real reports.

| Group | Class | Docs | Rows | rows found | wrong values | wrong unflagged | high share | high wrong | invented rows | units right | ranges right | dates found | wrong dates | words read |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| clean_image | lines | 8 | 76 | 98.7% | 0.0% | 0.0% | 88.0% | 0.0% | 1.3% | 94.7% | 100.0% | 100.0% | 0.0% | 99.4% |
| clean_image | reordered | 8 | 82 | 100.0% | 1.2% | 0.0% | 80.5% | 0.0% | 0.0% | 85.4% | 98.8% | 100.0% | 0.0% | 92.7% |
| clean_image | table | 8 | 79 | 97.5% | 0.0% | 0.0% | 74.0% | 0.0% | 2.5% | 93.5% | 100.0% | 100.0% | 0.0% | 93.2% |
| degraded | blurred | 8 | 84 | 100.0% | 6.0% | 3.6% | 8.3% | 0.0% | 0.0% | 66.7% | 95.2% | 100.0% | 0.0% | 85.2% |
| degraded | low_resolution | 8 | 82 | 63.4% | 55.8% | 0.0% | 0.0% | n/a | 29.7% | 0.0% | 28.8% | 12.5% | 0.0% | 45.9% |
| degraded | rotated | 8 | 75 | 98.7% | 5.4% | 1.4% | 28.4% | 4.8% | 1.3% | 59.5% | 71.6% | 100.0% | 0.0% | 88.7% |
| degraded | speckled | 8 | 79 | 73.4% | 6.9% | 0.0% | 25.9% | 0.0% | 7.9% | 62.1% | 74.1% | 87.5% | 0.0% | 75.7% |
| text_pdf | lines | 8 | 80 | 100.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% | 100.0% | 100.0% | 100.0% | 0.0% | n/a |
| text_pdf | qualitative | 8 | 72 | 100.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% | 100.0% | 100.0% | 100.0% | 0.0% | n/a |
| text_pdf | reordered | 8 | 79 | 100.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% | 100.0% | 100.0% | 100.0% | 0.0% | n/a |
| text_pdf | table | 8 | 78 | 100.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% | 100.0% | 100.0% | 100.0% | 0.0% | n/a |
| text_pdf | two_pages | 8 | 240 | 100.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% | 100.0% | 100.0% | 100.0% | 0.0% | n/a |
| text_pdf | wrapped | 8 | 64 | 100.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% | 100.0% | 100.0% | 100.0% | 0.0% | n/a |
| **text_pdf** | **all** | 48 | 613 | 100.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% | 100.0% | 100.0% | 100.0% | 0.0% | n/a |
| **clean_image** | **all** | 24 | 237 | 98.7% | 0.4% | 0.0% | 80.8% | 0.0% | 1.3% | 91.0% | 99.6% | 100.0% | 0.0% | 95.0% |
| **degraded** | **all** | 32 | 320 | 83.8% | 15.7% | 1.5% | 16.0% | 2.3% | 9.5% | 50.7% | 71.3% | 75.0% | 0.0% | 73.7% |

## Incorrect and incomplete documents

| Class | Expected rows | Found | Invented | Wrong values | Refused (expected) |
|---|---|---|---|---|---|
| cut_off | 10 | 7 | 0 | 0 | 0 (0) |
| empty_file | 0 | 0 | 0 | 0 | 1 (1) |
| impossible_values | 2 | 2 | 0 | 0 | 0 (0) |
| no_results | 0 | 0 | 0 | 0 | 0 (0) |
| not_a_report | 0 | 0 | 0 | 0 | 0 (0) |

## Thresholds (D3; degraded images have none)

| Group | Not met |
|---|---|
| text_pdf | all met |
| clean_image | all met |
