
import hashlib

import pymupdf
from fastapi.testclient import TestClient

from app.main import (
    app,
    parse_laboratory_observations,
)

client = TestClient(app)

TEST_TOKEN = "test-femme-internal-token"


def create_pdf(text: str) -> bytes:
    document = pymupdf.open()
    page = document.new_page()

    page.insert_text(
        (72, 72),
        text,
        fontsize=11,
    )

    content = document.tobytes()
    document.close()

    return content


def test_internal_endpoint_requires_authentication(monkeypatch):
    monkeypatch.setenv(
        "FEMME_INTELLIGENCE_TOKEN",
        TEST_TOKEN,
    )

    response = client.post(
        "/internal/v1/document-extractions/test-id",
        content=b"not-a-document",
        headers={
            "Content-Type": "application/pdf",
        },
    )

    assert response.status_code == 401


def test_internal_endpoint_requires_configured_secret(monkeypatch):
    monkeypatch.delenv(
        "FEMME_INTELLIGENCE_TOKEN",
        raising=False,
    )

    response = client.post(
        "/internal/v1/document-extractions/test-id",
        content=b"not-a-document",
        headers={
            "Content-Type": "application/pdf",
            "X-Femme-Service-Token": TEST_TOKEN,
        },
    )

    assert response.status_code == 503


def test_unsupported_content_type_is_rejected(monkeypatch):
    monkeypatch.setenv(
        "FEMME_INTELLIGENCE_TOKEN",
        TEST_TOKEN,
    )

    response = client.post(
        "/internal/v1/document-extractions/test-id",
        content=b"data",
        headers={
            "Content-Type": "text/plain",
            "X-Femme-Service-Token": TEST_TOKEN,
        },
    )

    assert response.status_code == 415


def test_pdf_extraction_returns_structured_lab_observations(monkeypatch):
    monkeypatch.setenv(
        "FEMME_INTELLIGENCE_TOKEN",
        TEST_TOKEN,
    )

    pdf_bytes = create_pdf(
        "Complete Blood Count\n"
        "Hemoglobin 12.5 g/dL 12.0 - 15.0\n"
        "WBC 6500 cells/uL 4000 - 11000\n"
    )

    response = client.post(
        "/internal/v1/document-extractions/extraction-123",
        content=pdf_bytes,
        headers={
            "Content-Type": "application/pdf",
            "X-Femme-Service-Token": TEST_TOKEN,
        },
    )

    assert response.status_code == 200

    result = response.json()

    assert result["extractionId"] == "extraction-123"
    assert result["sha256"] == hashlib.sha256(pdf_bytes).hexdigest()
    assert result["confidence"] is None

    extracted = result["extractedData"]

    assert extracted["pageCount"] == 1
    assert extracted["documentTypeHint"] == "LAB_REPORT"

    observations = extracted["laboratoryResults"]

    assert len(observations) == 2

    hemoglobin = observations[0]

    assert hemoglobin["testName"] == "Hemoglobin"
    assert hemoglobin["originalValue"] == "12.5"
    assert hemoglobin["unit"] == "g/dL"
    assert hemoglobin["referenceRange"] == "12.0 - 15.0"
    assert hemoglobin["sourcePage"] == 1
    assert "Hemoglobin 12.5" in hemoglobin["evidence"]


def test_lab_parser_requires_supporting_unit_range_or_flag():
    pages = [
        {
            "pageNumber": 1,
            "text": (
                "Patient age 18\n"
                "Hemoglobin 12.5 g/dL 12.0 - 15.0\n"
                "WBC 6500\n"
            ),
            "method": "embedded_text",
            "ocrConfidence": None,
        }
    ]

    results = parse_laboratory_observations(pages)

    assert len(results) == 1
    assert results[0].testName == "Hemoglobin"
    assert results[0].originalValue == "12.5"


def test_mismatched_pdf_signature_is_rejected(monkeypatch):
    monkeypatch.setenv(
        "FEMME_INTELLIGENCE_TOKEN",
        TEST_TOKEN,
    )

    response = client.post(
        "/internal/v1/document-extractions/test-id",
        content=b"This is not a PDF",
        headers={
            "Content-Type": "application/pdf",
            "X-Femme-Service-Token": TEST_TOKEN,
        },
    )

    assert response.status_code == 422
