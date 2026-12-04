from datetime import datetime

from app.schemas.auth import CamelModel


class DeletionOut(CamelModel):
    """The result of "Delete my data" (EVD-3). The account no longer exists when this is returned."""

    requested_at: datetime
    completed_at: datetime
    backups_clear_by: datetime
    documents_deleted: int
    files_deleted: int
