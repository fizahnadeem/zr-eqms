"""A university's regulators (REG-1), read-only for everyone signed in: the regulators the Super Admin allocated,
their rule documents and framework versions. Changes are asked for by email (MyRegulatorsOut.contactEmail)."""

import uuid

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse

from app.core.config import get_settings
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, csrf_protect
from app.routers.platform import MEDIA_TYPES
from app.schemas.regulators import MyRegulatorsOut
from app.services import regulators as service

router = APIRouter(prefix="/v1/regulator", tags=["regulator"], dependencies=[Depends(csrf_protect)])


@router.get("", response_model=MyRegulatorsOut, response_model_by_alias=True)
async def my_regulators(principal: CurrentPrincipal) -> MyRegulatorsOut:
    async with tenant_session(principal.university_id) as session:
        regulators = await service.my_regulators(session)
    return MyRegulatorsOut(regulators=regulators, contact_email=get_settings().support_email)


@router.get("/documents/{document_id}/file")
async def document_file(document_id: uuid.UUID, principal: CurrentPrincipal) -> FileResponse:
    """Row-level security hides documents of regulators not allocated to the caller's university (404)."""
    async with tenant_session(principal.university_id) as session:
        path, document = await service.document_file(session, document_id, get_settings().files_root)
    return FileResponse(path, media_type=MEDIA_TYPES[document.kind], filename=document.file_name)
