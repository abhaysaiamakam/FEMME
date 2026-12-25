MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

MuPDF error: format error: object is not a stream

# Extraction evaluation

Pipeline `femme-local-doc-intelligence/0.1.0`; synthetic set seed 20261209, 8 documents per class; PyMuPDF 2.1; Tesseract 5.5.0.
Made-up documents only: these figures say nothing about real reports.

| Group | Class | Docs | Rows | rows found | wrong values | invented rows | units right | ranges right | dates found | wrong dates | words read |
|---|---|---|---|---|---|---|---|---|---|---|---|
| clean_image | lines | 8 | 76 | 97.4% | 0.0% | 2.6% | 78.4% | 100.0% | 0.0% | n/a | 99.1% |
| clean_image | reordered | 8 | 82 | 65.9% | 100.0% | 0.0% | 100.0% | 0.0% | 0.0% | n/a | 90.4% |
| clean_image | table | 8 | 79 | 94.9% | 0.0% | 5.1% | 78.7% | 98.7% | 0.0% | n/a | 92.1% |
| degraded | blurred | 8 | 84 | 100.0% | 4.8% | 0.0% | 64.3% | 92.9% | 0.0% | n/a | 86.5% |
| degraded | low_resolution | 8 | 82 | 63.4% | 55.8% | 22.4% | 0.0% | 28.8% | 0.0% | n/a | 44.1% |
| degraded | rotated | 8 | 75 | 98.7% | 5.4% | 1.3% | 78.4% | 98.6% | 0.0% | n/a | 89.3% |
| degraded | speckled | 8 | 79 | 81.0% | 10.9% | 5.9% | 59.4% | 79.7% | 0.0% | n/a | 75.0% |
| text_pdf | lines | 8 | 80 | 100.0% | 0.0% | 0.0% | 71.2% | 100.0% | 0.0% | n/a | n/a |
| text_pdf | qualitative | 8 | 72 | 0.0% | n/a | n/a | n/a | n/a | 0.0% | n/a | n/a |
| text_pdf | reordered | 8 | 79 | 0.0% | n/a | n/a | n/a | n/a | 0.0% | n/a | n/a |
| text_pdf | table | 8 | 78 | 0.0% | n/a | n/a | n/a | n/a | 0.0% | n/a | n/a |
| text_pdf | two_pages | 8 | 240 | 0.0% | n/a | n/a | n/a | n/a | 0.0% | n/a | n/a |
| text_pdf | wrapped | 8 | 64 | 0.0% | n/a | n/a | n/a | n/a | 0.0% | n/a | n/a |
| **text_pdf** | **all** | 48 | 613 | 13.1% | 0.0% | 0.0% | 71.2% | 100.0% | 0.0% | n/a | n/a |
| **clean_image** | **all** | 24 | 237 | 85.7% | 26.6% | 2.9% | 84.2% | 72.9% | 0.0% | n/a | 93.7% |
| **degraded** | **all** | 32 | 320 | 85.6% | 16.1% | 6.8% | 54.7% | 79.2% | 0.0% | n/a | 73.6% |

## Incorrect and incomplete documents

| Class | Expected rows | Found | Invented | Wrong values | Refused (expected) |
|---|---|---|---|---|---|
| cut_off | 10 | 7 | 0 | 0 | 0 (0) |
| empty_file | 0 | 0 | 0 | 0 | 1 (1) |
| impossible_values | 2 | 0 | 0 | 0 | 0 (0) |
| no_results | 0 | 0 | 0 | 0 | 0 (0) |
| not_a_report | 0 | 0 | 0 | 0 | 0 (0) |

## Thresholds (D3; degraded images have none)

| Group | Not met |
|---|---|
| text_pdf | rows_found, units_right, dates_found |
| clean_image | wrong_values, invented_rows, units_right, ranges_right, dates_found |
