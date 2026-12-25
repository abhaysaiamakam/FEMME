
from __future__ import annotations

import hashlib
import os
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any

import pymupdf
import pytesseract
from fastapi import FastAPI, Header, HTTPException, Request
from PIL import Image, ImageFile
from pydantic import BaseModel

from app.core.auth import verify_service_token
from app.cross_condition.api import router as cross_condition_router
from app.discovery.api import router as discovery_router
from app.documents.condition_mentions import RULES_VERSION as MENTION_RULES_VERSION
from app.documents.condition_mentions import ConditionMention, find_condition_mentions
from app.documents.date_reader import read_dates
from app.documents.row_confidence import RULES_VERSION as CONFIDENCE_RULES_VERSION
from app.documents.row_confidence import rate_row
from app.documents.table_reader import (
    FAR_OUTSIDE_NOTE,
    LOW_WORD_CONFIDENCE,
    MAX_WORDS_PER_PAGE,
    RANGE_AT_START,
    Word,
    far_outside_range,
    is_unit,
    lines_from_words,
    read_table,
)
from app.documents.type_rules import TypeSuggestion, suggest_type
from app.reproductive.analytics.api import router as analytics_router
from app.reproductive.api import router as reproductive_router

SERVICE_VERSION = "femme-local-doc-intelligence/0.4.0"

MAX_DOCUMENT_BYTES = int(
    os.getenv("FEMME_MAX_DOCUMENT_SIZE_BYTES", str(25 * 1024 * 1024))
)

MAX_PDF_PAGES = 100
MAX_IMAGE_PIXELS = 20_000_000
MIN_EMBEDDED_TEXT_LENGTH = 40
OCR_DPI = 150
# 4 (one column of lines of varying size) read the synthetic clean images better than 6 (one uniform block):
# M5.3 Stage B, measured with the evaluation set.
OCR_PAGE_SEGMENTATION = 4

ALLOWED_MIME_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
}

Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
ImageFile.LOAD_TRUNCATED_IMAGES = False

LAB_VALUE_PATTERN = re.compile(
    r"^\s*"
    r"(?P<name>[A-Za-z][A-Za-z0-9 ()/.,_%+-]{1,70}?)"
    r"\s+"
    r"(?P<value>[<>]?\s*-?\d+(?:[.,]\d+)?)"
    r"\s*(?P<tail>.*?)\s*$"
)

REFERENCE_RANGE_PATTERN = re.compile(
    r"(?P<low>-?\d+(?:[.,]\d+)?)"
    r"\s*(?:-|–|—|\bto\b)"
    r"\s*(?P<high>-?\d+(?:[.,]\d+)?)",
    re.IGNORECASE,
)

UNIT_PATTERN = re.compile(
    r"\b(?:"
    r"mg/dL|g/dL|mmol/L|umol/L|µmol/L|"
    r"ng/mL|pg/mL|mcg/mL|µg/mL|"
    r"mIU/L|mIU/mL|IU/L|IU/mL|"
    r"U/L|U/mL|"
    r"cells/uL|cells/µL|"
    r"fL|pg|%"
    r")\b",
    re.IGNORECASE,
)

ABNORMAL_FLAG_PATTERN = re.compile(
    r"\b(HIGH|LOW|ABNORMAL|H|L)\b",
    re.IGNORECASE,
)


class PageMetadata(BaseModel):
    pageNumber: int
    extractionMethod: str
    characterCount: int
    ocrConfidence: float | None = None


class LaboratoryObservation(BaseModel):
    testName: str
    originalValue: str
    unit: str | None = None
    referenceRange: str | None = None
    reportedFlag: str | None = None
    sourcePage: int
    evidence: str
    ocrConfidence: float | None = None
    # How the row was read: "table" (from a header and columns) or "line" (a sentence-like line).
    layout: str | None = None
    # Things she should know about this row, in words; absent when there are none.
    readingNotes: list[str] | None = None
    # HIGH or LOW from stated checks, with the reasons (M5.3 Stage C). Never a percentage, never accuracy.
    confidence: str | None = None
    confidenceReasons: list[str] | None = None


class DocumentDate(BaseModel):
    """A date the document prints with a label, as printed (M5.3 Stage C). A suggestion, never applied by itself."""

    kind: str  # COLLECTED or REPORTED
    printed: str
    # A calendar date (YYYY-MM-DD) only when the printed text has one reading.
    date: str | None = None
    # Both readings when the printed text has two (03/04/2026); she chooses.
    readings: list[str] = []
    sourcePage: int
    evidence: str
    note: str | None = None


class ExtractionPayload(BaseModel):
    documentTypeHint: str | None = None
    # A suggestion for the owner to accept or dismiss (M5.2); absent when nothing is clear.
    typeSuggestion: TypeSuggestion | None = None
    pageCount: int
    pages: list[PageMetadata]
    laboratoryResults: list[LaboratoryObservation]
    dates: list[DocumentDate] = []
    confidenceRulesVersion: str | None = None
    # Filled only when the backend asks, which it does only with her consent (M5.7).
    conditionMentions: list[ConditionMention] = []
    conditionRulesVersion: str | None = None
    warnings: list[str]


class IntelligenceResponse(BaseModel):
    extractionId: str
    processingVersion: str
    sha256: str
    confidence: float | None
    extractedData: ExtractionPayload


app = FastAPI(
    title="FEMME Intelligence Service",
    description="Private local document intelligence engine",
    version=SERVICE_VERSION,
)


def verify_file_signature(
    path: Path,
    mime_type: str,
) -> None:
    with path.open("rb") as file:
        header = file.read(1024)

    valid = False

    if mime_type == "application/pdf":
        valid = b"%PDF-" in header

    elif mime_type == "image/jpeg":
        valid = header.startswith(b"\xff\xd8\xff")

    elif mime_type == "image/png":
        valid = header.startswith(b"\x89PNG\r\n\x1a\n")

    elif mime_type == "image/webp":
        valid = (
            len(header) >= 12
            and header.startswith(b"RIFF")
            and header[8:12] == b"WEBP"
        )

    if not valid:
        raise HTTPException(
            status_code=422,
            detail="File signature does not match its declared media type",
        )


def calculate_ocr_confidence(data: dict[str, Any]) -> float | None:
    values: list[float] = []

    for confidence in data.get("conf", []):
        try:
            value = float(confidence)

            if value >= 0:
                values.append(value)

        except (ValueError, TypeError):
            continue

    if not values:
        return None

    # This is a character-recognition signal, not medical
    # extraction accuracy or clinical confidence.
    return round(sum(values) / len(values) / 100, 4)


def perform_ocr(image: Image.Image) -> tuple[str, float | None]:
    text, confidence, _ = perform_ocr_words(image)
    return text, confidence


def _word_confidence(value: Any) -> float | None:
    try:
        confidence = float(value)
    except (ValueError, TypeError):
        return None

    return confidence if confidence >= 0 else None


def perform_ocr_words(
    image: Image.Image,
) -> tuple[str, float | None, list[Word]]:
    try:
        image.load()

        data = pytesseract.image_to_data(
            image,
            output_type=pytesseract.Output.DICT,
            config=f"--psm {OCR_PAGE_SEGMENTATION}",
            timeout=30,
        )

        lines: dict[tuple[str, str, str, str], list[str]] = {}
        words: list[Word] = []

        for index, word in enumerate(data["text"]):
            cleaned = str(word).strip()

            if not cleaned:
                continue

            key = (
                str(data["block_num"][index]),
                str(data["par_num"][index]),
                str(data["line_num"][index]),
                str(data["page_num"][index]),
            )

            lines.setdefault(key, []).append(cleaned)

            left, top = data["left"][index], data["top"][index]
            words.append(
                Word(
                    left,
                    top,
                    left + data["width"][index],
                    top + data["height"][index],
                    cleaned,
                    "/".join(key),
                    _word_confidence(data["conf"][index]),
                )
            )

        text = "\n".join(
            " ".join(line_words)
            for line_words in lines.values()
        )

        return text.strip(), calculate_ocr_confidence(data), words

    except RuntimeError as error:
        raise HTTPException(
            status_code=422,
            detail="OCR could not process the document page",
        ) from error


def extract_pdf_pages(
    path: Path,
) -> tuple[list[dict[str, Any]], list[str]]:
    pages: list[dict[str, Any]] = []
    warnings: list[str] = []

    try:
        document = pymupdf.open(path)

        if document.is_repaired:
            # The library mended a damaged file and read what was left; part of it may be missing.
            warnings.append(
                "The PDF file was damaged and had to be repaired; "
                "some pages or results may be missing"
            )

        if document.is_encrypted:
            raise HTTPException(
                status_code=422,
                detail="Encrypted PDFs are not supported",
            )

        if document.page_count == 0:
            raise HTTPException(
                status_code=422,
                detail="PDF contains no pages",
            )

        if document.page_count > MAX_PDF_PAGES:
            raise HTTPException(
                status_code=413,
                detail="PDF exceeds the supported page count",
            )

        for index, page in enumerate(document):
            text = page.get_text("text").strip()

            if len(re.sub(r"\s", "", text)) < MIN_EMBEDDED_TEXT_LENGTH:
                rect = page.rect

                scale = OCR_DPI / 72

                estimated_width = rect.width * scale
                estimated_height = rect.height * scale

                if (
                    estimated_width <= 0
                    or estimated_height <= 0
                    or estimated_width * estimated_height > MAX_IMAGE_PIXELS
                ):
                    warnings.append(
                        f"Page {index + 1}: page dimensions exceed OCR limits"
                    )

                    pages.append({
                        "pageNumber": index + 1,
                        "text": text,
                        "method": "embedded_text",
                        "ocrConfidence": None,
                    })

                    continue

                pixmap = page.get_pixmap(
                    matrix=pymupdf.Matrix(scale, scale),
                    alpha=False,
                )

                image = Image.frombytes(
                    "RGB",
                    [pixmap.width, pixmap.height],
                    pixmap.samples,
                )

                ocr_text, confidence, ocr_words = perform_ocr_words(image)

                if ocr_text:
                    text = ocr_text

                pages.append({
                    "pageNumber": index + 1,
                    "text": text,
                    "method": "ocr",
                    "ocrConfidence": confidence,
                    "words": ocr_words if ocr_text else [],
                })

            else:
                pages.append({
                    "pageNumber": index + 1,
                    "text": text,
                    "method": "embedded_text",
                    "ocrConfidence": None,
                    "words": [
                        Word(w[0], w[1], w[2], w[3], w[4])
                        for w in page.get_text("words")
                    ],
                })

        document.close()

        return pages, warnings

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=422,
            detail="PDF extraction failed",
        ) from error


def extract_image_page(
    path: Path,
) -> tuple[list[dict[str, Any]], list[str]]:
    try:
        with Image.open(path) as image:
            if (
                image.width <= 0
                or image.height <= 0
                or image.width * image.height > MAX_IMAGE_PIXELS
            ):
                raise HTTPException(
                    status_code=413,
                    detail="Image dimensions exceed the supported limit",
                )

            image.load()
            rgb_image = image.convert("RGB")

        text, confidence, words = perform_ocr_words(rgb_image)

        return [
            {
                "pageNumber": 1,
                "text": text,
                "method": "ocr",
                "ocrConfidence": confidence,
                "words": words,
            }
        ], []

    except HTTPException:
        raise

    except Exception as error:
        raise HTTPException(
            status_code=422,
            detail="Image extraction failed",
        ) from error


def parse_laboratory_observations(
    pages: list[dict[str, Any]],
) -> list[LaboratoryObservation]:
    return parse_page_results(pages)[0]


def _read_unit(tail: str, range_text: str | None) -> str | None:
    """The first printed token of the tail that looks like a unit, as printed. Never converted."""
    rest = tail.replace(range_text, " ") if range_text else tail

    for token in rest.split():
        cleaned = token.strip("(),;")

        if is_unit(cleaned):
            return cleaned

    unit_match = UNIT_PATTERN.search(rest)

    return unit_match.group(0).strip() if unit_match else None


def _add(
    observations: list[LaboratoryObservation],
    scanned: bool,
    lowest_word_confidence: float | None,
    observation: LaboratoryObservation,
) -> None:
    level, reasons = rate_row(
        layout=observation.layout or "line",
        scanned=scanned,
        lowest_word_confidence=lowest_word_confidence,
        value=observation.originalValue,
        unit=observation.unit,
        reference_range=observation.referenceRange,
        notes=observation.readingNotes or [],
    )
    observation.confidence = level
    observation.confidenceReasons = reasons
    observations.append(observation)


def parse_page_results(
    pages: list[dict[str, Any]],
) -> tuple[list[LaboratoryObservation], list[str]]:
    """Result rows, and a warning for each page where lines had to be left out."""
    observations: list[LaboratoryObservation] = []
    warnings: list[str] = []
    seen: set[tuple[int, str, str, str | None]] = set()

    for page in pages:
        page_number = page["pageNumber"]
        words: list[Word] = page.get("words") or []
        scanned = page["method"] == "ocr"

        if len(words) > MAX_WORDS_PER_PAGE:
            warnings.append(
                f"Page {page_number}: too many words to read by position; "
                "it was read as lines of text"
            )
            words = []
        left_out = 0

        reading = read_table(words) if words else None

        if reading is not None and reading.has_header:
            for row in reading.rows:
                key = (page_number, row.name.lower(), row.value, row.unit)

                if key in seen:
                    continue

                seen.add(key)
                _add(
                    observations,
                    scanned,
                    row.lowest_confidence,
                    LaboratoryObservation(
                        testName=row.name,
                        originalValue=row.value,
                        unit=row.unit,
                        referenceRange=row.reference_range,
                        reportedFlag=row.flag,
                        sourcePage=page_number,
                        evidence=row.evidence[:240],
                        ocrConfidence=page["ocrConfidence"],
                        layout="table",
                        readingNotes=(
                            row.notes
                            + (
                                [FAR_OUTSIDE_NOTE]
                                if scanned and far_outside_range(row.value, row.reference_range)
                                else []
                            )
                        )
                        or None,
                    )
                )

            left_out = reading.left_out
            lines: list[tuple[str, float | None]] = []
        elif words:
            # no header: read lines rebuilt from positions, so a table without a header still reads as rows
            lines = lines_from_words(words)
        else:
            lines = [(text, None) for text in page["text"].splitlines()]

        for raw_line, line_confidence in lines:
            line = re.sub(r"\s+", " ", raw_line).strip()

            if not line or len(line) > 500:
                continue

            match = LAB_VALUE_PATTERN.match(line)

            if not match:
                continue

            name = match.group("name").strip(" .:-")
            value = match.group("value").strip()
            tail = match.group("tail").strip()

            if len(name) < 2:
                continue

            if RANGE_AT_START.match(tail):
                # "name 12.0 - 15.0": the number is the first limit of a range, not a result
                left_out += 1
                continue

            range_match = REFERENCE_RANGE_PATTERN.search(tail)
            flag_match = ABNORMAL_FLAG_PATTERN.search(tail)

            reference_range = (
                range_match.group(0).strip()
                if range_match
                else None
            )

            unit = _read_unit(tail, reference_range)

            # Avoid interpreting arbitrary dates and numbers as lab results.
            # Require at least a recognizable unit, reference interval or flag.
            if not (range_match or unit or flag_match):
                continue

            reported_flag = (
                flag_match.group(0).upper()
                if flag_match
                else None
            )

            key = (page_number, name.lower(), value, unit)

            if key in seen:
                continue

            seen.add(key)

            _add(
                observations,
                scanned,
                line_confidence,
                LaboratoryObservation(
                    testName=name,
                    originalValue=value,
                    unit=unit,
                    referenceRange=reference_range,
                    reportedFlag=reported_flag,
                    sourcePage=page_number,
                    evidence=line[:240],
                    ocrConfidence=page["ocrConfidence"],
                    layout="line",
                    readingNotes=(
                        (
                            ["The scan was hard to read here; check this row against the document."]
                            if line_confidence is not None
                            and line_confidence < LOW_WORD_CONFIDENCE
                            else []
                        )
                        + (
                            [FAR_OUTSIDE_NOTE]
                            if scanned and far_outside_range(value, reference_range)
                            else []
                        )
                    )
                    or None,
                )
            )

        if left_out:
            warnings.append(
                f"Page {page_number}: {left_out} line(s) looked like results but "
                "could not be read with certainty and were left out"
            )

    return observations, warnings


def build_extraction(
    extraction_id: str,
    path: Path,
    mime_type: str,
    checksum: str,
    find_conditions: bool = False,
) -> IntelligenceResponse:
    if mime_type == "application/pdf":
        pages, warnings = extract_pdf_pages(path)
    else:
        pages, warnings = extract_image_page(path)

    observations, reading_warnings = parse_page_results(pages)
    warnings.extend(reading_warnings)

    page_lines = [
        (
            page["pageNumber"],
            [text for text, _ in lines_from_words(page["words"])]
            if page.get("words") and len(page["words"]) <= MAX_WORDS_PER_PAGE
            else page["text"].splitlines(),
        )
        for page in pages
    ]

    dates = [
        DocumentDate(
            kind=found.kind,
            printed=found.printed,
            date=found.iso,
            readings=found.readings,
            sourcePage=found.source_page,
            evidence=found.evidence,
            note=found.note,
        )
        for found in read_dates(page_lines)
    ]

    combined_text = "\n".join(
        page["text"] for page in pages
    ).lower()

    document_type_hint = (
        "LAB_REPORT"
        if any(
            term in combined_text
            for term in (
                "laboratory",
                "lab report",
                "reference range",
                "hemoglobin",
                "haemoglobin",
                "complete blood count",
            )
        )
        else None
    )

    page_metadata = [
        PageMetadata(
            pageNumber=page["pageNumber"],
            extractionMethod=page["method"],
            characterCount=len(page["text"]),
            ocrConfidence=page["ocrConfidence"],
        )
        for page in pages
    ]

    payload = ExtractionPayload(
        documentTypeHint=document_type_hint,
        typeSuggestion=suggest_type("\n".join(page["text"] for page in pages)),
        pageCount=len(pages),
        pages=page_metadata,
        laboratoryResults=observations,
        dates=dates,
        confidenceRulesVersion=CONFIDENCE_RULES_VERSION,
        warnings=warnings,
        conditionMentions=find_condition_mentions(page_lines) if find_conditions else [],
        conditionRulesVersion=MENTION_RULES_VERSION if find_conditions else None,
    )

    return IntelligenceResponse(
        extractionId=extraction_id,
        processingVersion=SERVICE_VERSION,
        sha256=checksum,
        # No calibrated medical-extraction confidence is claimed.
        confidence=None,
        extractedData=payload,
    )


app.include_router(reproductive_router)
app.include_router(analytics_router)
app.include_router(cross_condition_router)
app.include_router(discovery_router)


@app.get("/health")
async def health_check():
    return {
        "service": "femme-intelligence",
        "status": "healthy",
        "version": SERVICE_VERSION,
        "ocrAvailable": shutil.which("tesseract") is not None,
    }


@app.post(
    "/internal/v1/document-extractions/{extraction_id}",
    response_model=IntelligenceResponse,
)
async def process_document(
    extraction_id: str,
    request: Request,
    x_femme_service_token: str | None = Header(
        default=None,
        alias="X-Femme-Service-Token",
    ),
    x_femme_find_conditions: str | None = Header(
        default=None,
        alias="X-Femme-Find-Conditions",
    ),
):
    verify_service_token(x_femme_service_token)

    mime_type = request.headers.get("content-type", "").split(";")[0].strip()

    if mime_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Unsupported document media type",
        )

    content_length = request.headers.get("content-length")

    if content_length:
        try:
            declared_size = int(content_length)
        except ValueError as error:
            raise HTTPException(
                status_code=400,
                detail="Invalid Content-Length",
            ) from error

        if declared_size <= 0 or declared_size > MAX_DOCUMENT_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Document size exceeds the configured limit",
            )

    checksum = hashlib.sha256()
    total_bytes = 0
    temporary_path: Path | None = None

    try:
        with tempfile.NamedTemporaryFile(
            prefix="femme-document-",
            suffix=".upload",
            delete=False,
        ) as temporary_file:
            temporary_path = Path(temporary_file.name)

            async for chunk in request.stream():
                if not chunk:
                    continue

                total_bytes += len(chunk)

                if total_bytes > MAX_DOCUMENT_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail="Document size exceeds the configured limit",
                    )

                checksum.update(chunk)
                temporary_file.write(chunk)

        if total_bytes == 0:
            raise HTTPException(
                status_code=400,
                detail="Empty document",
            )

        verify_file_signature(temporary_path, mime_type)

        return build_extraction(
            extraction_id=extraction_id,
            path=temporary_path,
            mime_type=mime_type,
            checksum=checksum.hexdigest(),
            find_conditions=x_femme_find_conditions == "yes",
        )

    finally:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)
