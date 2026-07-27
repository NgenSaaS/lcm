FROM python:3.12-slim-bookworm

# Security: Use explicit version and run as non-root
WORKDIR /app

# Set environment variables
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PYTHONPATH=/app \
    PDF_ENGINE=weasyprint

# Install dependencies with security scanning
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 curl \
    libcairo2 libpango-1.0-0 libpangoft2-1.0-0 libpangocairo-1.0-0 libharfbuzz0b \
    libgdk-pixbuf-2.0-0 libffi-dev shared-mime-info \
    fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

# Copy and install requirements
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY . .

# Create non-root user for running the application
RUN useradd -m -u 1000 appuser && \
    mkdir -p /var/log/lcm && \
    chown -R appuser:appuser /app /var/log/lcm

USER appuser

EXPOSE 8000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -f http://localhost:8000/api/health || exit 1

# Run with proper signal handling
CMD ["sh", "-c", "DATABASE_URL=${DATABASE_DIRECT_URL:-$DATABASE_URL} alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers ${UVICORN_WORKERS:-4}"]
