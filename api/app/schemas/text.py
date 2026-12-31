"""Text fields that must say something (QA bug #12): surrounding spaces are stripped before the length check, so a
name or title of only spaces is refused with 422 instead of being stored empty."""

from typing import Annotated

from pydantic import StringConstraints

Name80 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Name120 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Title200 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Title300 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
