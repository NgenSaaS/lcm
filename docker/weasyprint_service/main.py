"""Internal HTML→PDF microservice (WeasyPrint). Use only on the Docker private network."""
from __future__ import annotations

from io import BytesIO

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from weasyprint import HTML

app = FastAPI(title="WeasyPrint render", version="1.0.0")


class RenderRequest(BaseModel):
    html: str
    base_url: str = Field(default="", description="Filesystem base URL for relative assets")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/render")
def render_pdf(body: RenderRequest) -> Response:
    try:
        buf = BytesIO()
        base = body.base_url.strip() or None
        HTML(string=body.html, base_url=base).write_pdf(target=buf)
        data = buf.getvalue()
        if not data.startswith(b"%PDF"):
            raise RuntimeError("WeasyPrint produced empty or invalid PDF")
        return Response(content=data, media_type="application/pdf")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e)) from e
