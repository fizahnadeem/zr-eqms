""" "Delete my data" (EVD-3). Any signed-in person may erase themselves; nobody may erase someone else here."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Response

from app.adapters.notifier import Notifier, deliver
from app.core.config import get_settings
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now, csrf_protect, get_notifier, session_cookie_name
from app.schemas.privacy import DeletionOut
from app.services import emails, files
from app.services import privacy as privacy_service

router = APIRouter(prefix="/v1/me", tags=["privacy"], dependencies=[Depends(csrf_protect)])


@router.post("/deletion", response_model=DeletionOut, response_model_by_alias=True)
async def delete_my_data(
    principal: CurrentPrincipal,
    current: Now,
    response: Response,
    background: BackgroundTasks,
    notifier: Annotated[Notifier, Depends(get_notifier)],
) -> DeletionOut:
    settings = get_settings()
    async with tenant_session(principal.university_id) as session:
        result, keys = await privacy_service.erase_me(session, principal, current, settings.backup_retention_days)
    # After commit: the rows are gone, so the files go too. The session went with the account.
    files.remove(settings.files_root, keys)
    response.delete_cookie(
        session_cookie_name(settings), path="/", secure=settings.session_cookie_secure, httponly=True, samesite="lax"
    )
    clear_by = result.backups_clear_by.date().isoformat()
    background.add_task(deliver, notifier, emails.deletion_confirmed(principal.email, clear_by))
    return result
