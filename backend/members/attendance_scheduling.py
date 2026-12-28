from datetime import time, timedelta
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import (
    AdminAccount,
    AttendanceAuditLog,
    AttendanceSession,
    SundaySchoolClass,
    SundaySchoolSession,
)

LAGOS_TIME_ZONE = ZoneInfo("Africa/Lagos")
ATTENDANCE_START_TIME = time(6)
REOPEN_DURATION_HOURS = (1, 4, 24)
DEFAULT_REOPEN_DURATION_HOURS = 4


def lagos_now(now=None):
    return timezone.localtime(now or timezone.now(), LAGOS_TIME_ZONE)


def is_sunday_school_window_open(now=None):
    local_now = lagos_now(now)
    return (
        local_now.weekday() == 6
        and local_now.time() >= ATTENDANCE_START_TIME
    )


def effective_session_status(session, now=None):
    current_time = now or timezone.now()
    local_now = lagos_now(current_time)

    if session.status == getattr(session, "REOPENED", None):
        if session.reopened_until and current_time < session.reopened_until:
            return session.REOPENED
        return getattr(session, "LOCKED", "locked")

    if session.status == getattr(session, "LOCKED", object()):
        return session.LOCKED

    if session.date < local_now.date():
        return getattr(session, "LOCKED", "locked")

    return session.status


def is_session_editable(session, now=None):
    status = effective_session_status(session, now)
    local_now = lagos_now(now)
    if status == getattr(session, "REOPENED", None):
        return True

    if (
        session.date != local_now.date()
        or (
            getattr(session, "service_type", None) != AttendanceSession.SPECIAL
            and local_now.time() < ATTENDANCE_START_TIME
        )
    ):
        return False

    return status in (
        getattr(session, "DRAFT", None),
        getattr(session, "OPEN", None),
    )


def reopen_expiry(duration_hours, now=None):
    allowed_durations = {str(hours) for hours in REOPEN_DURATION_HOURS}
    duration_value = str(duration_hours).strip()
    if duration_value not in allowed_durations:
        raise ValidationError({
            "duration_hours": f"Choose one of: {', '.join(map(str, REOPEN_DURATION_HOURS))} hours."
        })

    duration_hours = int(duration_value)
    return duration_hours, (now or timezone.now()) + timedelta(hours=duration_hours)


def ensure_sunday_school_session(sunday_class, created_by, now=None):
    local_now = lagos_now(now)
    session = SundaySchoolSession.objects.filter(
        sunday_school_class=sunday_class,
        date=local_now.date(),
    ).first()
    if session:
        return session, False

    if (
        not sunday_class.is_active
        or not sunday_class.enrollments.filter(is_active=True).exists()
        or not is_sunday_school_window_open(local_now)
    ):
        return None, False

    return SundaySchoolSession.objects.get_or_create(
        sunday_school_class=sunday_class,
        date=local_now.date(),
        defaults={"created_by": created_by},
    )


@transaction.atomic
def create_scheduled_attendance_sessions(created_by, now=None):
    local_now = lagos_now(now)
    result = {
        "date": local_now.date().isoformat(),
        "attendance_sessions_created": 0,
        "sunday_school_sessions_created": 0,
    }

    if local_now.time() < ATTENDANCE_START_TIME:
        return result

    scheduled_services = {
        6: (
            (AttendanceSession.SUNDAY, AttendanceSession.PRE_SERMON),
            (AttendanceSession.SUNDAY, AttendanceSession.POST_SERMON),
        ),
        1: ((AttendanceSession.TUESDAY, AttendanceSession.NO_STAGE),),
        3: ((AttendanceSession.THURSDAY, AttendanceSession.NO_STAGE),),
    }

    for service_type, stage in scheduled_services.get(local_now.weekday(), ()):
        session, created = AttendanceSession.objects.get_or_create(
            date=local_now.date(),
            service_type=service_type,
            stage=stage,
            title="",
            defaults={"created_by": created_by},
        )
        if created:
            AttendanceAuditLog.objects.create(
                session=session,
                performed_by=created_by,
                action=AttendanceAuditLog.CREATED,
                details={"source": "scheduled"},
            )
            result["attendance_sessions_created"] += 1

    if local_now.weekday() == 6:
        for sunday_class in SundaySchoolClass.objects.filter(
            is_active=True,
            enrollments__is_active=True,
        ).distinct():
            _, created = SundaySchoolSession.objects.get_or_create(
                sunday_school_class=sunday_class,
                date=local_now.date(),
                defaults={"created_by": created_by},
            )
            result["sunday_school_sessions_created"] += int(created)

    return result
