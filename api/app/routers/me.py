""" "Delete my data" (EVD-3), and since phase 11 "Download my data" and notification preferences. Each acts only
on the signed-in person; nobody can act on someone else here."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Response

from app.adapters.notifier import Notifier, deliver
from app.core.config import get_settings
from app.db.session import tenant_session
from app.routers.deps import CurrentPrincipal, Now, csrf_protect, get_notifier, session_cookie_name
from app.schemas.privacy import DeletionOut, NotificationPrefs, PersonalExport
from app.services import emails, files, preferences
from app.services import export as export_service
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


@router.post("/export", response_model=PersonalExport, response_model_by_alias=True)
async def export_my_data(principal: CurrentPrincipal, current: Now) -> PersonalExport:
    """The person's own data as JSON (profile, records created, reviews, own audit entries). Audited. POST, so the
    CSRF check applies: the export writes an audit entry."""
    async with tenant_session(principal.university_id) as session:
        return await export_service.export_me(session, principal, current)


@router.get("/notification-preferences", response_model=NotificationPrefs, response_model_by_alias=True)
async def get_notification_preferences(principal: CurrentPrincipal) -> NotificationPrefs:
    async with tenant_session(principal.university_id) as session:
        return await preferences.get_mine(session, principal)


@router.put("/notification-preferences", response_model=NotificationPrefs, response_model_by_alias=True)
async def set_notification_preferences(body: NotificationPrefs, principal: CurrentPrincipal) -> NotificationPrefs:
    """Audited as notificationPreferencesChanged when something changes."""
    async with tenant_session(principal.university_id) as session:
        return await preferences.set_mine(session, principal, body)
