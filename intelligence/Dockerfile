# FEMME intelligence service (FastAPI). Stateless: never connects to the database.
# Build:  docker build -t femme-intelligence ./intelligence
# Run:    docker run -e FEMME_INTELLIGENCE_TOKEN=... -p 127.0.0.1:8010:8010 femme-intelligence
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Tesseract is required for OCR of scanned PDFs and images. Packages are brought up to the fixes the distribution
# already has, so an image built later is not older than its base (M6.1 F-04).
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /srv

COPY requirements.txt constraints.txt ./
# pip itself is removed afterwards: the service never installs anything, and pip carries copies of libraries of its own (F-12).
RUN pip install -r requirements.txt -c constraints.txt \
    && pip uninstall -y pip

COPY app ./app

RUN useradd --system --uid 10001 --no-create-home femme
USER femme

EXPOSE 8010

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8010/health', timeout=4).status == 200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8010"]
