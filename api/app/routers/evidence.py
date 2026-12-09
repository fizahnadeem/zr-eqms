"""Evidence library (EVD-1, EVD-2, AI-3). Any signed-in user reads their university's evidence; changes need
the Edit right. Uploads are multipart: the file plus the fields of UploadFields / VersionFields."""

import uuid
from typing import Annotated, TypeVar

from fastapi import APIRouter, Depends, Form, UploadFile
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.permissions import Right
from app.core.principal import Principal
from app.db.session import tenant_session
from app.models import Document
from app.routers.deps import CurrentPrincipal, csrf_protect, require
from app.schemas.evidence import EvidenceOut, EvidenceText, LinkCriterion, TagDecision, UploadFields, VersionFields
from app.services import evidence as evidence_service
from app.services import files
from app.services import scope as scope_service

router = APIRouter(prefix="/v1/evidence", tags=["evidence"], dependencies=[Depends(csrf_protect)])
Editor = Annotated[Principal, Depends(require(Right.EDIT))]
Fields = TypeVar("Fields", bound=BaseModel)


def _validated(model: type[Fields], **values: object) -> Fields:
    try:
        return model.model_validate(values)
    except ValidationError as error:
        fields = sorted({".".join(str(part) for part in item["loc"]) for item in error.errors()})
        raise ApiError(422, "invalid_request", fields) from None


async def _store(upload: UploadFile, principal: Principal) -> files.StoredFile:
    settings = get_settings()
    return await files.store(upload, principal.university_id, settings.files_root, settings.max_upload_mb * 1024 * 1024)


@router.get("", response_model=list[EvidenceOut], response_model_by_alias=True)
async def list_evidence(principal: CurrentPrincipal) -> list[EvidenceOut]:
    async with tenant_session(principal.university_id) as session:
        scope = await scope_service.load(session, principal)
        items = await evidence_service.list_evidence(session)
        changeable = await evidence_service.changeable_codes(session, scope)
        return [item.model_copy(update={"can_change": item.id in changeable}) for item in items]


@router.get("/{code}", response_model=EvidenceOut, response_model_by_alias=True)
async def get_evidence(code: str, principal: CurrentPrincipal) -> EvidenceOut:
    async with tenant_session(principal.university_id) as session:
        document = await evidence_service.get_document(session, code)
        scope = await scope_service.load(session, principal)
        return evidence_service.to_out(document).model_copy(update={"can_change": _may_change(scope, document)})


def _may_change(scope: scope_service.Scope, document: Document) -> bool:
    try:
        scope.check_evidence(document)
    except ApiError:
        return False
    return True


async def _check_change(principal: Principal, code: str) -> None:
    """404 for a record outside the caller's scope (services/scope.py), before any file is written."""
    async with tenant_session(principal.university_id) as session:
        document = await evidence_service.get_document(session, code)
        (await scope_service.load(session, principal)).check_evidence(document)


@router.get("/{code}/text", response_model=EvidenceText, response_model_by_alias=True)
async def get_text(code: str, principal: CurrentPrincipal) -> EvidenceText:
    """The latest version's extracted text, identifiers already removed. For checking extraction and OCR."""
    async with tenant_session(principal.university_id) as session:
        return await evidence_service.extracted_text(session, code)


@router.post("", status_code=201, response_model=EvidenceOut, response_model_by_alias=True)
async def upload(
    editor: Editor,
    file: UploadFile,
    title: Annotated[str, Form()],
    type: Annotated[str, Form()],
    program: Annotated[str, Form()],
    owner: Annotated[str, Form()],
    expires_on: Annotated[str | None, Form(alias="expiresOn")] = None,
    note: Annotated[str, Form()] = "",
    program_id: Annotated[str | None, Form(alias="programId")] = None,
) -> EvidenceOut:
    fields = _validated(
        UploadFields,
        title=title,
        type=type,
        program=program,
        owner=owner,
        expires_on=expires_on or None,
        note=note,
        program_id=program_id or None,
    )
    async with tenant_session(editor.university_id) as session:
        (await scope_service.load(session, editor)).check_evidence_program(fields.program_id)
    stored = await _store(file, editor)
    try:
        async with tenant_session(editor.university_id) as session:
            return evidence_service.to_out(await evidence_service.create(session, editor, fields, stored))
    except BaseException:
        files.remove(get_settings().files_root, [stored.key])
        raise


@router.post("/{code}/versions", status_code=201, response_model=EvidenceOut, response_model_by_alias=True)
async def upload_version(
    code: str,
    editor: Editor,
    file: UploadFile,
    owner: Annotated[str, Form()],
    expires_on: Annotated[str | None, Form(alias="expiresOn")] = None,
    note: Annotated[str, Form()] = "",
) -> EvidenceOut:
    fields = _validated(VersionFields, owner=owner, expires_on=expires_on or None, note=note)
    await _check_change(editor, code)  # 404 (unknown or out of scope) before the file is written
    stored = await _store(file, editor)
    try:
        async with tenant_session(editor.university_id) as session:
            return evidence_service.to_out(await evidence_service.add_version(session, editor, code, fields, stored))
    except BaseException:
        files.remove(get_settings().files_root, [stored.key])
        raise


@router.delete("/{code}", status_code=204)
async def delete_evidence(code: str, editor: Editor) -> None:
    await _check_change(editor, code)
    async with tenant_session(editor.university_id) as session:
        keys = await evidence_service.delete(session, editor, code)
    # After commit: the rows are gone, so the files can go too (EVD-3).
    files.remove(get_settings().files_root, keys)


@router.patch("/{code}/tags/{tag_id}", response_model=EvidenceOut, response_model_by_alias=True)
async def decide_tag(code: str, tag_id: uuid.UUID, body: TagDecision, editor: Editor) -> EvidenceOut:
    await _check_change(editor, code)
    async with tenant_session(editor.university_id) as session:
        return evidence_service.to_out(await evidence_service.decide_tag(session, editor, code, tag_id, body.status))


@router.post("/{code}/tags", status_code=201, response_model=EvidenceOut, response_model_by_alias=True)
async def link_criterion(code: str, body: LinkCriterion, editor: Editor) -> EvidenceOut:
    await _check_change(editor, code)
    async with tenant_session(editor.university_id) as session:
        return evidence_service.to_out(await evidence_service.link(session, editor, code, body.criterion_id))
