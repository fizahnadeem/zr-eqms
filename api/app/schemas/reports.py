"""Report builder (GOV-1, phase 11, slice 9): a report is a dataset, its columns, filters and an optional grouping,
run on request against the live modules. Only definitions are saved; rows never are."""

from datetime import datetime
from typing import Literal

from pydantic import Field

from app.schemas.auth import CamelModel

Dataset = Literal["evidence", "criteria", "findings", "actions", "risks", "kpis"]
ColumnType = Literal["text", "enum", "date", "number", "bool"]
FilterOp = Literal["eq", "ne", "contains", "before", "after", "min", "max", "is"]
Cell = str | float | int | bool | None


class ColumnInfo(CamelModel):
    key: str
    type: ColumnType
    options: list[str] = Field(default_factory=list)  # enum values; the screen words them


class DatasetInfo(CamelModel):
    key: Dataset
    columns: list[ColumnInfo]
    available: bool  # false when the plan does not include the module


class ReportFilter(CamelModel):
    column: str = Field(min_length=1, max_length=40)
    op: FilterOp
    value: str = Field(max_length=200)


class ReportDefinition(CamelModel):
    dataset: Dataset
    columns: list[str] = Field(min_length=1, max_length=12)
    filters: list[ReportFilter] = Field(default_factory=list, max_length=10)
    group_by: str | None = None
    sort_by: str | None = None
    sort_desc: bool = False


class GroupCount(CamelModel):
    value: Cell
    count: int


class ReportResult(CamelModel):
    dataset: Dataset
    columns: list[str]
    rows: list[list[Cell]]  # at most MAX_ROWS; the CSV export carries them all
    total: int  # rows matching the filters
    truncated: bool
    groups: list[GroupCount] | None  # with group_by: a count per value, largest first


class SavedReportIn(CamelModel):
    name: str = Field(min_length=1, max_length=120)
    definition: ReportDefinition


class SavedReportOut(CamelModel):
    id: str
    name: str
    definition: ReportDefinition
    created_by: str
    created_by_id: str | None
    created_at: datetime
    updated_at: datetime
    can_change: bool  # the author, or the Administer right
