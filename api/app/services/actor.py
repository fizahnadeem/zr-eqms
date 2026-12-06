import uuid


class Actor:
    """Who acts in the console: a Super Admin (actor_id and label), or the operator (app.cli, no id)."""

    def __init__(self, actor_id: uuid.UUID | None, label: str) -> None:
        self.id = actor_id
        self.label = label
