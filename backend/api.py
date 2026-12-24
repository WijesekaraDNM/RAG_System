"""JobPilot RAG API. Run from the backend folder: uvicorn api:app --reload"""
import os
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import psycopg
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from google.genai.errors import ServerError
from pydantic import BaseModel, Field, ValidationError
from psycopg.types.json import Jsonb

import rag
from rag_engine.profile import extract_master_profile, save_profile
from rag_engine.retrieval import retrieve_for_job
from rag_engine.generation import (
    analyze_job,
    generate_cover_letter,
    generate_resume,
)
from rag_engine.formatting import extract_format_profile, normalize_format_profile
from rag_engine.schemas import CoverLetterDocument, JobRequirements, MasterProfile, ResumeDocument
from rag_engine.rendering import (
    TemplateName,
    render_cover_letter_docx,
    render_cover_letter_pdf,
    render_resume_docx,
    render_resume_pdf,
)
from rag_engine.verification import verify_cover_letter, verify_resume

BACKEND_DIR = Path(__file__).resolve().parent
DOCS = BACKEND_DIR / "docs"
EMAIL = os.getenv("USER_EMAIL", "me@example.com")
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
state: dict[str, int] = {}
logger = logging.getLogger(__name__)


def connect():
    return psycopg.connect(rag.DATABASE_URL)


@asynccontextmanager
async def lifespan(app: FastAPI):
    with connect() as conn:
        state["user_id"] = rag.init_db(conn, EMAIL)
    yield


app = FastAPI(title="JobPilot RAG API", lifespan=lifespan)


@app.exception_handler(ServerError)
async def handle_gemini_server_error(_request, exc: ServerError):
    """Return a retryable service error when Gemini is temporarily unavailable."""
    logger.error("Gemini server error: %s", exc)
    return JSONResponse(
        status_code=503,
        content={
            "detail": "Gemini is temporarily unavailable or experiencing high demand. "
            "Please wait briefly and retry the request."
        },
    )


class Question(BaseModel):
    question: str = Field(min_length=1, max_length=20000)


class JobRequest(BaseModel):
    job_posting: str = Field(min_length=50, max_length=50000)
    job_requirements: JobRequirements | None = None


def current_user_id() -> int:
    user_id = state.get("user_id")
    if user_id is None:
        raise HTTPException(503, "The backend has not finished starting up.")
    return user_id


def _get_verified_profile(conn, user_id: int) -> MasterProfile:
    row = conn.execute(
        "SELECT master_profile_json, verified FROM profiles WHERE user_id = %s",
        (user_id,),
    ).fetchone()
    if not row:
        raise HTTPException(409, "Extract a candidate profile before generating documents.")
    if not row[1]:
        raise HTTPException(409, "Review the extracted profile, then confirm it first.")
    try:
        return MasterProfile.model_validate(row[0])
    except ValidationError as exc:
        raise HTTPException(409, "The stored profile is invalid; extract it again.") from exc


def _latest_cv_format_profile(conn, user_id: int) -> dict:
    row = conn.execute(
        "SELECT id, file_path, formatting_profile FROM documents "
        "WHERE user_id = %s AND type = 'cv' ORDER BY uploaded_at DESC, id DESC LIMIT 1",
        (user_id,),
    ).fetchone()
    if not row:
        return normalize_format_profile(None)
    document_id, relative_path, stored_profile = row
    if isinstance(stored_profile, dict) and stored_profile.get("version") == 1:
        return normalize_format_profile(stored_profile)

    source = (DOCS / relative_path).resolve()
    if source.is_relative_to(DOCS.resolve()) and source.is_file():
        try:
            profile = extract_format_profile(source)
            conn.execute(
                "UPDATE documents SET formatting_profile = %s WHERE id = %s",
                (Jsonb(profile), document_id),
            )
            return profile
        except Exception:
            logger.exception("Could not infer saved CV formatting profile for %s", relative_path)
    return normalize_format_profile(None)


def _save_generated_document(user_id: int, kind: str, job_text: str, document, report: dict, format_profile: dict) -> int:
    evidence_ids = report["cited_evidence_ids"]
    with connect() as conn:
        row = conn.execute(
            """
            INSERT INTO generated_documents (
                user_id, document_type, job_description, document_json,
                evidence_ids, verification_status, verification_report, formatting_profile
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                user_id,
                kind,
                job_text,
                Jsonb(document.model_dump()),
                evidence_ids,
                report["status"],
                Jsonb(report),
                Jsonb(format_profile),
            ),
        ).fetchone()
        return row[0]


@app.post("/documents")
def upload(
    file: UploadFile = File(...),
    doc_type: Literal["cv", "cover_letter", "certificate", "project", "other"] = Form(...),
):
    filename = Path(file.filename or "").name
    if not filename or Path(filename).suffix.lower() not in rag.SUPPORTED:
        raise HTTPException(400, "Use a PDF, DOCX, TXT, MD, PNG, JPG or WEBP file.")

    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Maximum upload size is 10 MB.")

    target = DOCS / doc_type / filename
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)

    formatting_profile = {}
    if doc_type == "cv":
        try:
            formatting_profile = extract_format_profile(target)
        except Exception:
            logger.exception("Could not infer CV formatting profile for %s", filename)

    user_id = current_user_id()
    try:
        with connect() as conn:
            rag.ingest(conn, user_id, DOCS)
            conn.execute(
                "UPDATE profiles SET verified = FALSE, updated_at = now() WHERE user_id = %s",
                (user_id,),
            )
            row = conn.execute(
                "SELECT id FROM documents WHERE user_id = %s AND file_path = %s",
                (user_id, f"{doc_type}/{filename}"),
            ).fetchone()
            if row:
                if doc_type == "cv":
                    conn.execute(
                        "UPDATE documents SET uploaded_at = now(), formatting_profile = %s WHERE id = %s",
                        (Jsonb(formatting_profile), row[0]),
                    )
                else:
                    conn.execute("UPDATE documents SET uploaded_at = now() WHERE id = %s", (row[0],))
    except Exception:
        target.unlink(missing_ok=True)
        raise

    if not row:
        target.unlink(missing_ok=True)
        raise HTTPException(422, "No readable text found in the uploaded document.")
    return {"id": row[0], "file": filename}


@app.get("/documents")
def list_documents():
    with connect() as conn:
        rows = conn.execute(
            "SELECT id, type, file_path, uploaded_at FROM documents "
            "WHERE user_id = %s ORDER BY id",
            (current_user_id(),),
        ).fetchall()
    return [
        {"id": row[0], "type": row[1], "path": row[2], "uploaded_at": row[3]}
        for row in rows
    ]


@app.delete("/documents/{doc_id}")
def delete_document(doc_id: int):
    with connect() as conn:
        row = conn.execute(
            "DELETE FROM documents WHERE id = %s AND user_id = %s RETURNING file_path",
            (doc_id, current_user_id()),
        ).fetchone()
        if row:
            conn.execute(
                "UPDATE profiles SET verified = FALSE, updated_at = now() WHERE user_id = %s",
                (current_user_id(),),
            )
    if not row:
        raise HTTPException(404, "Document not found.")

    path = (DOCS / row[0]).resolve()
    if path.is_relative_to(DOCS.resolve()):
        path.unlink(missing_ok=True)
    return {"deleted": doc_id}


@app.post("/ask")
def ask(body: Question):
    with connect() as conn:
        return {"answer": rag.answer(conn, current_user_id(), body.question)}


@app.post("/profile/extract")
def extract_profile():
    user_id = current_user_id()
    with connect() as conn:
        rows = conn.execute(
            "SELECT type, file_path, parsed_text FROM documents "
            "WHERE user_id = %s ORDER BY CASE WHEN type = 'cv' THEN 0 ELSE 1 END, id",
            (user_id,),
        ).fetchall()
    text = "\n\n".join(
        f"--- Document type: {doc_type}; source: {file_path} ---\n{parsed_text}"
        for doc_type, file_path, parsed_text in rows
    )
    if not text.strip():
        raise HTTPException(409, "Upload at least one readable candidate document first.")

    try:
        profile = extract_master_profile(text)
        with connect() as conn:
            profile_id = save_profile(conn, user_id, profile)
    except (ValueError, ValidationError) as exc:
        raise HTTPException(502, str(exc)) from exc

    return {"profile_id": profile_id, "profile": profile.model_dump(), "verified": False}


@app.get("/profile")
def get_profile():
    with connect() as conn:
        row = conn.execute(
            "SELECT id, master_profile_json, version, verified, updated_at "
            "FROM profiles WHERE user_id = %s",
            (current_user_id(),),
        ).fetchone()
    if not row:
        raise HTTPException(404, "No profile has been extracted yet.")
    return {
        "id": row[0],
        "profile": row[1],
        "version": row[2],
        "verified": row[3],
        "updated_at": row[4],
    }


@app.put("/profile")
def update_profile(profile: MasterProfile):
    user_id = current_user_id()
    with connect() as conn:
        row = conn.execute(
            """
            UPDATE profiles
            SET master_profile_json = %s,
                version = version + 1,
                verified = FALSE,
                updated_at = now()
            WHERE user_id = %s
            RETURNING id, version, updated_at
            """,
            (Jsonb(profile.model_dump()), user_id),
        ).fetchone()
    if not row:
        raise HTTPException(404, "Extract a profile before editing it.")
    return {
        "id": row[0],
        "profile": profile.model_dump(),
        "version": row[1],
        "verified": False,
        "updated_at": row[2],
    }


@app.post("/profile/confirm")
def confirm_profile():
    with connect() as conn:
        row = conn.execute(
            "UPDATE profiles SET verified = TRUE, updated_at = now() "
            "WHERE user_id = %s RETURNING id, version",
            (current_user_id(),),
        ).fetchone()
    if not row:
        raise HTTPException(404, "Extract a profile before confirming it.")
    return {"profile_id": row[0], "version": row[1], "verified": True}


@app.post("/jobs/analyze")
def job_analyze(body: JobRequest):
    try:
        return analyze_job(body.job_posting).model_dump()
    except (ValueError, ValidationError) as exc:
        raise HTTPException(502, str(exc)) from exc


def _generate_document(body: JobRequest, kind: Literal["resume", "cover_letter"]):
    user_id = current_user_id()
    try:
        job = body.job_requirements or analyze_job(body.job_posting)
        with connect() as conn:
            profile = _get_verified_profile(conn, user_id)
            evidence = retrieve_for_job(conn, user_id, job)
            format_profile = _latest_cv_format_profile(conn, user_id)
        if not evidence:
            raise HTTPException(422, "No relevant evidence was found in the uploaded documents.")

        if kind == "resume":
            document = generate_resume(job, profile, evidence)
            report = verify_resume(document, {row[0] for row in evidence})
        else:
            document = generate_cover_letter(job, profile, evidence)
            report = verify_cover_letter(document, {row[0] for row in evidence})

        document_id = _save_generated_document(user_id, kind, body.job_posting, document, report, format_profile)
    except HTTPException:
        raise
    except (ValueError, ValidationError) as exc:
        raise HTTPException(502, str(exc)) from exc

    return {
        "id": document_id,
        "document_type": kind,
        "document": document.model_dump(),
        "formatting_profile": format_profile,
        "verification": report,
    }


@app.post("/documents/resume/generate")
def generate_resume_endpoint(body: JobRequest):
    return _generate_document(body, "resume")


@app.post("/documents/cover-letter/generate")
def generate_cover_letter_endpoint(body: JobRequest):
    return _generate_document(body, "cover_letter")


@app.get("/generated-documents/{document_id}/download")
def download_generated_document(
    document_id: int,
    template: TemplateName = "match",
    file_format: Literal["docx", "pdf"] = "docx",
):
    with connect() as conn:
        row = conn.execute(
            "SELECT document_type, document_json, formatting_profile FROM generated_documents "
            "WHERE id = %s AND user_id = %s",
            (document_id, current_user_id()),
        ).fetchone()

    if not row:
        raise HTTPException(404, "Generated document not found.")

    kind, payload, stored_format_profile = row
    format_profile = normalize_format_profile(stored_format_profile)
    try:
        if kind == "resume":
            resume = ResumeDocument.model_validate(payload)
            if file_format == "pdf":
                file_buffer = render_resume_pdf(resume, template, format_profile)
                media_type = "application/pdf"
                filename = f"jobpilot-resume-{document_id}.pdf"
            else:
                file_buffer = render_resume_docx(resume, template, format_profile)
                media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                filename = f"jobpilot-resume-{document_id}.docx"
        elif kind == "cover_letter":
            letter = CoverLetterDocument.model_validate(payload)
            if file_format == "pdf":
                file_buffer = render_cover_letter_pdf(letter, template, format_profile)
                media_type = "application/pdf"
                filename = f"jobpilot-cover-letter-{document_id}.pdf"
            else:
                file_buffer = render_cover_letter_docx(letter, template, format_profile)
                media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                filename = f"jobpilot-cover-letter-{document_id}.docx"
        else:
            raise HTTPException(422, "Unsupported generated document type.")
    except ValidationError as exc:
        raise HTTPException(409, "Stored draft is invalid; generate it again.") from exc

    return StreamingResponse(
        file_buffer,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
