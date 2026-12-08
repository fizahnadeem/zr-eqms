"""Surveys (SUR-1): staff build a survey in English, Arabic and Urdu, open it, share its link, and read the results.

Respondents answer through the public link without signing in. A response stores the answers and the language
only: no name, email, address or IP. The public path learns the university from the survey's unguessable token
(survey_university(), migration 0008) and then reads and writes under row-level security like any request.

Questions can change only while the survey is a draft, so every stored answer matches the questions it answered.
"""

import secrets
import uuid
from collections import Counter
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.core.plans import Feature, has_feature
from app.core.principal import Principal
from app.db.session import system_session
from app.models import Survey, SurveyResponse
from app.schemas.quality import PublicSurveyOut, QuestionResult, SurveyIn, SurveyOut, SurveyResults
from app.services import audit

MAX_TEXT_ANSWER = 2000
LATEST_TEXTS = 50
TRANSITIONS = {("draft", "open"), ("open", "closed"), ("closed", "open")}


def _title(body: SurveyIn) -> dict[str, str]:
    return {key: value.strip() for key, value in body.title.model_dump().items() if value.strip()}


def _questions(body: SurveyIn) -> list[dict[str, Any]]:
    return [question.model_dump(mode="json", by_alias=True) for question in body.questions]


def _out(survey: Survey, responses: int) -> SurveyOut:
    return SurveyOut(
        id=str(survey.id),
        token=survey.token,
        title=dict(survey.title),
        audience=survey.audience,
        status=survey.status,
        closes_on=survey.closes_on,
        questions=list(survey.questions),
        responses=responses,
        created_at=survey.created_at,
    )


async def _get(session: AsyncSession, survey_id: uuid.UUID) -> Survey:
    survey = await session.get(Survey, survey_id)
    if survey is None:
        raise ApiError(404, "survey_not_found")
    return survey


async def _count(session: AsyncSession, survey_id: uuid.UUID) -> int:
    return (await session.execute(select(func.count()).where(SurveyResponse.survey_id == survey_id))).scalar_one()


async def list_surveys(session: AsyncSession) -> list[SurveyOut]:
    counts = dict(
        (await session.execute(select(SurveyResponse.survey_id, func.count()).group_by(SurveyResponse.survey_id))).all()
    )
    surveys = (await session.execute(select(Survey).order_by(Survey.created_at.desc()))).scalars()
    return [_out(survey, counts.get(survey.id, 0)) for survey in surveys]


async def survey_out(session: AsyncSession, survey_id: uuid.UUID) -> SurveyOut:
    survey = await _get(session, survey_id)
    return _out(survey, await _count(session, survey_id))


async def create(session: AsyncSession, editor: Principal, body: SurveyIn, now: datetime) -> Survey:
    survey = Survey(
        university_id=editor.university_id,
        token=secrets.token_urlsafe(18),
        title=_title(body),
        audience=body.audience,
        status="draft",
        closes_on=body.closes_on,
        questions=_questions(body),
        created_by=editor.user_id,
        created_at=now,
    )
    session.add(survey)
    await session.flush()
    await _audit(session, editor, "surveyCreated", survey, {"questions": len(body.questions)})
    return survey


async def update(session: AsyncSession, editor: Principal, survey_id: uuid.UUID, body: SurveyIn) -> None:
    survey = await _get(session, survey_id)
    if survey.status != "draft":
        raise ApiError(409, "survey_not_draft")
    survey.title, survey.audience, survey.closes_on = _title(body), body.audience, body.closes_on
    survey.questions = _questions(body)
    await session.flush()
    await _audit(session, editor, "surveyUpdated", survey, {"questions": len(body.questions)})


async def set_status(session: AsyncSession, editor: Principal, survey_id: uuid.UUID, status: str) -> None:
    survey = await _get(session, survey_id)
    if survey.status == status:
        return
    if (survey.status, status) not in TRANSITIONS:
        raise ApiError(409, "invalid_transition")
    previous, survey.status = survey.status, status
    await session.flush()
    await _audit(session, editor, "surveyUpdated", survey, {"from": previous, "to": status})


async def _audit(
    session: AsyncSession, editor: Principal, action: audit.AuditAction, survey: Survey, details: dict[str, Any]
) -> None:
    await audit.record(
        session,
        action,
        university_id=editor.university_id,
        actor_id=editor.user_id,
        actor_label=editor.name,
        target_type="survey",
        target_id=survey.title.get("en", "")[:120],
        details=details,
    )


# --- Public link ----------------------------------------------------------------------------------------------


async def university_for_token(token: str) -> uuid.UUID:
    if not token or len(token) > 40:
        raise ApiError(404, "survey_unavailable")
    async with system_session() as session:
        university_id = (
            await session.execute(text("SELECT survey_university(:token)"), {"token": token})
        ).scalar_one_or_none()
        # A university whose plan has no surveys (phase 10) answers like an unknown link: nothing to reveal.
        plan = (
            await session.execute(text("SELECT plan FROM universities WHERE id = :u"), {"u": university_id})
        ).scalar_one_or_none()
    if university_id is None or plan is None or not has_feature(plan, Feature.QUALITY):
        raise ApiError(404, "survey_unavailable")
    return uuid.UUID(str(university_id))


def accepting(survey: Survey, today: date) -> bool:
    return survey.status == "open" and (survey.closes_on is None or survey.closes_on >= today)


async def public_survey(session: AsyncSession, token: str, today: date) -> PublicSurveyOut:
    survey = await _by_token(session, token)
    return PublicSurveyOut(
        token=survey.token,
        title=dict(survey.title),
        status="open" if accepting(survey, today) else "closed",
        closes_on=survey.closes_on,
        questions=list(survey.questions),
    )


async def _by_token(session: AsyncSession, token: str) -> Survey:
    survey = (
        await session.execute(select(Survey).where(Survey.token == token, Survey.status != "draft"))
    ).scalar_one_or_none()
    if survey is None:
        raise ApiError(404, "survey_unavailable")
    return survey


def validate_answers(questions: list[dict[str, Any]], answers: dict[str, int | str]) -> dict[str, int | str]:
    """Every required question answered, ratings 1 to 5, a listed option, text within the limit; unknown ids refused."""
    known = {question["id"]: question for question in questions}
    bad = [key for key in answers if key not in known]
    clean: dict[str, int | str] = {}
    for question_id, question in known.items():
        value = answers.get(question_id)
        if isinstance(value, str):
            value = value.strip()
        if value is None or value == "":
            if question["required"]:
                bad.append(question_id)
            continue
        if question["type"] == "rating":
            ok = isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 5
        elif question["type"] == "single":
            ok = isinstance(value, str) and value in {option["value"] for option in question["options"]}
        else:
            ok = isinstance(value, str) and len(value) <= MAX_TEXT_ANSWER
        if ok:
            clean[question_id] = value
        else:
            bad.append(question_id)
    if bad:
        raise ApiError(422, "invalid_answers", sorted(set(bad)))
    return clean


async def respond(
    session: AsyncSession, token: str, language: str, answers: dict[str, int | str], now: datetime
) -> None:
    survey = await _by_token(session, token)
    if not accepting(survey, now.date()):
        raise ApiError(404, "survey_unavailable")
    clean = validate_answers(list(survey.questions), answers)
    session.add(
        SurveyResponse(
            university_id=survey.university_id,
            survey_id=survey.id,
            language=language,
            answers=clean,
            submitted_at=now,
        )
    )
    await session.flush()


# --- Results --------------------------------------------------------------------------------------------------


def _one_decimal(value: Decimal) -> float:
    return float(value.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def analyse(questions: list[dict[str, Any]], responses: list[tuple[str, dict[str, Any]]]) -> list[QuestionResult]:
    """Per-question counts, the mean rating (one decimal, half up) and the newest text answers.

    `responses` is (language, answers), newest first."""
    results: list[QuestionResult] = []
    for question in questions:
        values = [answers[question["id"]] for _, answers in responses if question["id"] in answers]
        result = QuestionResult(question_id=question["id"], type=question["type"], answered=len(values))
        if question["type"] == "rating":
            counts: Counter[int] = Counter(map(int, values))
            result.counts = {str(score): counts.get(score, 0) for score in range(1, 6)}
            if values:
                result.mean = _one_decimal(Decimal(sum(int(value) for value in values)) / len(values))
        elif question["type"] == "single":
            chosen: Counter[str] = Counter(map(str, values))
            result.counts = {option["value"]: chosen.get(option["value"], 0) for option in question["options"]}
        else:
            result.texts = [str(value) for value in values[:LATEST_TEXTS]]
        results.append(result)
    return results


async def results(session: AsyncSession, survey_id: uuid.UUID) -> SurveyResults:
    survey = await _get(session, survey_id)
    rows = (
        await session.execute(
            select(SurveyResponse.language, SurveyResponse.answers)
            .where(SurveyResponse.survey_id == survey_id)
            .order_by(SurveyResponse.submitted_at.desc())
        )
    ).all()
    responses = [(language, dict(answers)) for language, answers in rows]
    return SurveyResults(
        survey_id=str(survey.id),
        responses=len(responses),
        by_language=dict(Counter(language for language, _ in responses)),
        questions=analyse(list(survey.questions), responses),
    )
