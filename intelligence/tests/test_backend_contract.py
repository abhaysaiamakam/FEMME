"""Contract between the NestJS backend and this service (M2.6, NFR-005).

The shared files live in ``contracts/intelligence/`` at the repository root;
the backend checks the same files in
``backend/src/modules/document-processing/__tests__/intelligence-contract.spec.ts``.

- ``openapi.json``: this service's OpenAPI for the routes the backend calls.
- ``document-extraction.request.json``: path, method, header and media types.
- ``fixtures/lab-report.pdf`` and ``fixtures/lab-report.response.json``: a
  synthetic document and the exact response this service gives for it.

Run with ``FEMME_UPDATE_CONTRACTS=1`` to regenerate the files after an
intended change, then review the diff; never edit them by hand.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pymupdf
from fastapi.testclient import TestClient

from app.main import ALLOWED_MIME_TYPES, app

CONTRACT_DIR = Path(__file__).resolve().parents[2] / "contracts" / "intelligence"
FIXTURES = CONTRACT_DIR / "fixtures"
BACKEND_PATHS = ("/health", "/internal/v1/document-extractions/{extraction_id}", "/internal/v1/reproductive/analyses", "/internal/v1/reproductive/cycle-analytics", "/internal/v1/reproductive/cycle-patterns", "/internal/v1/cross-condition/analyses", "/internal/v1/discovery/search")
TOKEN = "test-femme-contract-token"
UPDATE = os.environ.get("FEMME_UPDATE_CONTRACTS") == "1"

client = TestClient(app)


def _write_or_compare(path: Path, text: str) -> None:
    if UPDATE:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return
    assert path.read_text() == text, f"{path.name} is out of date: regenerate with FEMME_UPDATE_CONTRACTS=1"


def _referenced(value: object, schemas: dict, found: set[str]) -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            if key == "$ref" and isinstance(child, str) and child.startswith("#/components/schemas/"):
                name = child.rsplit("/", 1)[-1]
                if name not in found:
                    found.add(name)
                    _referenced(schemas[name], schemas, found)
            else:
                _referenced(child, schemas, found)
    elif isinstance(value, list):
        for item in value:
            _referenced(item, schemas, found)


def _backend_openapi() -> dict:
    document = app.openapi()
    paths = {path: document["paths"][path] for path in BACKEND_PATHS}
    schemas = document.get("components", {}).get("schemas", {})
    used: set[str] = set()
    _referenced(paths, schemas, used)
    return {
        "openapi": document["openapi"],
        "info": document["info"],
        "paths": paths,
        "components": {"schemas": {name: schemas[name] for name in sorted(used)}},
    }


def test_openapi_for_backend_routes_is_current():
    _write_or_compare(CONTRACT_DIR / "openapi.json", json.dumps(_backend_openapi(), indent=2, sort_keys=True) + "\n")


def test_request_contract_matches_the_service():
    contract = json.loads((CONTRACT_DIR / "document-extraction.request.json").read_text())

    assert set(contract["mediaTypes"]) == ALLOWED_MIME_TYPES
    operation = app.openapi()["paths"][contract["pathTemplate"]][contract["method"].lower()]
    headers = {p["name"] for p in operation["parameters"] if p["in"] == "header"}
    assert contract["tokenHeader"] in headers


def test_health_answers_what_the_backend_reads():
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


def _synthetic_lab_report() -> bytes:
    document = pymupdf.open()
    page = document.new_page()
    page.insert_text(
        (72, 72),
        "Complete Blood Count\nHemoglobin 12.5 g/dL 12.0 - 15.0\nWBC 6500 cells/uL 4000 - 11000\n",
        fontsize=11,
    )
    content = document.tobytes(garbage=0, deflate=False, no_new_id=True)
    document.close()
    return content


def test_response_fixture_is_this_services_real_output(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", TOKEN)
    pdf_path = FIXTURES / "lab-report.pdf"
    if UPDATE:
        FIXTURES.mkdir(parents=True, exist_ok=True)
        pdf_path.write_bytes(_synthetic_lab_report())

    response = client.post(
        "/internal/v1/document-extractions/contract-extraction-1",
        content=pdf_path.read_bytes(),
        headers={"Content-Type": "application/pdf", "X-Femme-Service-Token": TOKEN},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["extractedData"]["laboratoryResults"], "the fixture must exercise laboratory observations"
    _write_or_compare(FIXTURES / "lab-report.response.json", json.dumps(body, indent=2, sort_keys=True) + "\n")


def test_page_confidence_is_always_sent():
    """TD-67: the backend requires pages[].ocrConfidence (null or 0-1).

    Pydantic marks it optional (default None), but the response model
    serialises defaults, so the field is always present. This pins that.
    """
    from app.main import PageMetadata

    page = PageMetadata(pageNumber=1, extractionMethod="embedded_text", characterCount=10)

    assert "ocrConfidence" in page.model_dump()
    assert page.model_dump()["ocrConfidence"] is None
    assert PageMetadata(pageNumber=1, extractionMethod="ocr", characterCount=10, ocrConfidence=0.87).model_dump()["ocrConfidence"] == 0.87
