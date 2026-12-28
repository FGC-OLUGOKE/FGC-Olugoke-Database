from datetime import date, datetime, timedelta, timezone as datetime_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .attendance_scheduling import (
    create_scheduled_attendance_sessions,
    ensure_sunday_school_session,
    lagos_now,
)
from .models import (
    AdminAccount,
    AttendanceEntry,
    AttendanceGuest,
    AttendanceSession,
    Member,
    SundaySchoolClass,
    SundaySchoolClassTeacher,
    SundaySchoolEnrollment,
    SundaySchoolSession,
)


class AttendanceSchedulingTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username="scheduler-admin@example.com",
            email="scheduler-admin@example.com",
        )
        AdminAccount.objects.create(
            user=self.user,
            role=AdminAccount.SUPER_ADMIN,
        )
        self.active_class = SundaySchoolClass.objects.create(name="Primary")
        self.archived_class = SundaySchoolClass.objects.create(
            name="Archived",
            is_active=False,
        )
        member = Member.objects.create(
            first_name="Active",
            last_name="Student",
            gender="Female",
            date_of_birth=date(2010, 1, 1),
            category="Children",
        )
        SundaySchoolEnrollment.objects.create(
            member=member,
            sunday_school_class=self.active_class,
        )

    def test_sunday_schedule_creates_both_service_stages_and_active_classes_once(self):
        sunday_morning = datetime(
            2026, 1, 4, 5, 0, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=sunday_morning,
        ):
            first_run = create_scheduled_attendance_sessions(self.user)
            second_run = create_scheduled_attendance_sessions(self.user)

        self.assertEqual(first_run["attendance_sessions_created"], 2)
        self.assertEqual(first_run["sunday_school_sessions_created"], 1)
        self.assertEqual(second_run["attendance_sessions_created"], 0)
        self.assertEqual(second_run["sunday_school_sessions_created"], 0)
        self.assertEqual(
            set(
                AttendanceSession.objects.filter(
                    service_type=AttendanceSession.SUNDAY,
                ).values_list("stage", flat=True)
            ),
            {
                AttendanceSession.PRE_SERMON,
                AttendanceSession.POST_SERMON,
            },
        )
        self.assertTrue(
            SundaySchoolSession.objects.filter(
                sunday_school_class=self.active_class,
                date=date(2026, 1, 4),
            ).exists()
        )
        self.assertFalse(
            SundaySchoolSession.objects.filter(
                sunday_school_class=self.archived_class,
            ).exists()
        )

    def test_weekday_schedule_creates_tuesday_and_thursday_services(self):
        for scheduled_at, service_type in (
            (
                datetime(2026, 1, 6, 5, 0, tzinfo=datetime_timezone.utc),
                AttendanceSession.TUESDAY,
            ),
            (
                datetime(2026, 1, 8, 5, 0, tzinfo=datetime_timezone.utc),
                AttendanceSession.THURSDAY,
            ),
        ):
            with self.subTest(service_type=service_type):
                with patch(
                    "members.attendance_scheduling.timezone.now",
                    return_value=scheduled_at,
                ):
                    result = create_scheduled_attendance_sessions(self.user)

                self.assertEqual(result["attendance_sessions_created"], 1)
                self.assertTrue(
                    AttendanceSession.objects.filter(
                        date=result["date"],
                        service_type=service_type,
                    ).exists()
                )

    def test_new_sunday_class_receives_a_session_after_six_am(self):
        sunday_morning = datetime(
            2026, 1, 4, 8, 0, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=sunday_morning,
        ):
            session, created = ensure_sunday_school_session(
                self.active_class,
                self.user,
            )

        self.assertTrue(created)
        self.assertEqual(session.date, date(2026, 1, 4))

    def test_sunday_class_before_six_am_waits_for_the_scheduled_job(self):
        sunday_before_six = datetime(
            2026, 1, 4, 4, 59, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=sunday_before_six,
        ):
            session, created = ensure_sunday_school_session(
                self.active_class,
                self.user,
            )

        self.assertIsNone(session)
        self.assertFalse(created)

    def test_empty_active_class_does_not_receive_a_scheduled_or_on_demand_session(self):
        empty_class = SundaySchoolClass.objects.create(name="Empty")
        sunday_morning = datetime(
            2026, 1, 4, 8, 0, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=sunday_morning,
        ):
            scheduled = create_scheduled_attendance_sessions(self.user)
            session, created = ensure_sunday_school_session(
                empty_class,
                self.user,
            )

        self.assertEqual(scheduled["sunday_school_sessions_created"], 1)
        self.assertIsNone(session)
        self.assertFalse(created)
        self.assertFalse(
            SundaySchoolSession.objects.filter(
                sunday_school_class=empty_class,
            ).exists()
        )


class AttendanceScheduleApiTests(APITestCase):
    def setUp(self):
        user_model = get_user_model()
        self.super_user = user_model.objects.create_user(
            username="super-admin@example.com",
            email="super-admin@example.com",
        )
        AdminAccount.objects.create(
            user=self.super_user,
            role=AdminAccount.SUPER_ADMIN,
        )
        self.super_token = Token.objects.create(user=self.super_user).key

    @override_settings(CRON_SECRET="test-cron-secret")
    def test_scheduler_endpoint_requires_bearer_secret(self):
        response = self.client.get("/api/attendance/sessions/scheduled/")

        self.assertEqual(response.status_code, 403)

    @override_settings(CRON_SECRET="test-cron-secret")
    def test_scheduler_endpoint_creates_scheduled_sessions(self):
        sunday_morning = datetime(
            2026, 1, 4, 5, 0, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=sunday_morning,
        ):
            response = self.client.get(
                "/api/attendance/sessions/scheduled/",
                HTTP_AUTHORIZATION="Bearer test-cron-secret",
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["attendance_sessions_created"], 2)

    def test_routine_attendance_cannot_be_created_on_the_wrong_weekday(self):
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {self.super_token}"
        )
        sunday_morning = datetime(
            2026, 1, 4, 5, 0, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=sunday_morning,
        ):
            response = self.client.post(
                "/api/attendance/sessions/",
                {
                    "date": "2026-01-03",
                    "service_type": AttendanceSession.SUNDAY,
                    "stage": AttendanceSession.PRE_SERMON,
                    "title": "",
                },
                format="json",
            )

        self.assertEqual(response.status_code, 400)
        self.assertIn("date", response.data)

    def test_attendance_session_duplicate_is_rejected(self):
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {self.super_token}"
        )
        sunday_morning = datetime(
            2026, 1, 4, 5, 0, tzinfo=datetime_timezone.utc
        )
        payload = {
            "date": "2026-01-04",
            "service_type": AttendanceSession.SUNDAY,
            "stage": AttendanceSession.PRE_SERMON,
            "title": "",
        }
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=sunday_morning,
        ):
            first_response = self.client.post(
                "/api/attendance/sessions/",
                payload,
                format="json",
            )
            duplicate_response = self.client.post(
                "/api/attendance/sessions/",
                payload,
                format="json",
            )

        self.assertEqual(first_response.status_code, 201, first_response.data)
        self.assertEqual(duplicate_response.status_code, 400)
        self.assertTrue(
            "date" in duplicate_response.data
            or "non_field_errors" in duplicate_response.data
        )


class AttendanceSnapshotApiTests(APITestCase):
    def setUp(self):
        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username="snapshot-admin@example.com",
            email="snapshot-admin@example.com",
        )
        AdminAccount.objects.create(
            user=self.user,
            role=AdminAccount.SUPER_ADMIN,
        )
        token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        self.members = [
            Member.objects.create(
                first_name=first_name,
                last_name="Member",
                gender="Female",
                date_of_birth=date(2000, 1, 1),
                category="Adult",
            )
            for first_name in ("Present", "Absent", "Unrecorded")
        ]

    def session_payload(self, attendance, guests):
        return {
            "date": lagos_now().date().isoformat(),
            "service_type": AttendanceSession.SPECIAL,
            "stage": AttendanceSession.NO_STAGE,
            "title": "Community event",
            "attendance": attendance,
            "unregisteredAttendees": guests,
        }

    def test_create_and_update_persist_member_and_guest_snapshots(self):
        initial = self.client.post(
            "/api/attendance/sessions/",
            self.session_payload(
                {
                    str(self.members[0].id): AttendanceEntry.PRESENT,
                    str(self.members[1].id): AttendanceEntry.ABSENT,
                    str(self.members[2].id): "not-recorded",
                },
                [{"name": "First Guest"}],
            ),
            format="json",
        )

        self.assertEqual(initial.status_code, 201, initial.data)
        session_id = initial.data["id"]
        session = AttendanceSession.objects.get(pk=session_id)
        self.assertEqual(session.status, AttendanceSession.DRAFT)
        self.assertEqual(
            set(session.entries.values_list("member_id", "status")),
            {
                (self.members[0].id, AttendanceEntry.PRESENT),
                (self.members[1].id, AttendanceEntry.ABSENT),
            },
        )
        guest_id = session.guests.get().id

        updated = self.client.patch(
            f"/api/attendance/sessions/{session_id}/",
            self.session_payload(
                {
                    str(self.members[0].id): AttendanceEntry.ABSENT,
                    str(self.members[2].id): AttendanceEntry.PRESENT,
                },
                [{"id": guest_id, "name": "Updated Guest"}],
            ),
            format="json",
        )

        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(
            set(session.entries.values_list("member_id", "status")),
            {
                (self.members[0].id, AttendanceEntry.ABSENT),
                (self.members[2].id, AttendanceEntry.PRESENT),
            },
        )
        self.assertEqual(session.guests.count(), 1)
        self.assertEqual(session.guests.get().full_name, "Updated Guest")

    def test_invalid_guest_rolls_back_created_session_and_member_entries(self):
        response = self.client.post(
            "/api/attendance/sessions/",
            self.session_payload(
                {str(self.members[0].id): AttendanceEntry.PRESENT},
                [{"name": "   "}],
            ),
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertFalse(
            AttendanceSession.objects.filter(title="Community event").exists()
        )
        self.assertFalse(AttendanceEntry.objects.exists())
        self.assertFalse(AttendanceGuest.objects.exists())

    def test_past_special_session_cannot_be_created_to_bypass_cutoff(self):
        payload = self.session_payload({}, [])
        payload["date"] = (lagos_now().date() - timedelta(days=1)).isoformat()

        response = self.client.post(
            "/api/attendance/sessions/",
            payload,
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("date", response.data)

    def test_existing_session_schedule_identity_cannot_be_changed(self):
        session_date = date(2026, 1, 3)
        session = AttendanceSession.objects.create(
            date=session_date,
            service_type=AttendanceSession.SPECIAL,
            stage=AttendanceSession.NO_STAGE,
            title="Community event",
            created_by=self.user,
        )
        current_time = datetime(
            2026, 1, 3, 10, 0, tzinfo=datetime_timezone.utc
        )

        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=current_time,
        ):
            response = self.client.patch(
                f"/api/attendance/sessions/{session.id}/",
                {"date": "2026-01-04"},
                format="json",
            )

        self.assertEqual(response.status_code, 400)
        self.assertIn("date", response.data)

    def test_expired_session_requires_reopen_and_relocks_after_duration(self):
        session = AttendanceSession.objects.create(
            date=date(2026, 1, 3),
            service_type=AttendanceSession.SPECIAL,
            stage=AttendanceSession.NO_STAGE,
            title="Locked event",
            created_by=self.user,
        )
        expired_at = datetime(2026, 1, 4, 0, 1, tzinfo=datetime_timezone.utc)

        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=expired_at,
        ):
            detail = self.client.get(f"/api/attendance/sessions/{session.id}/")
            denied_edit = self.client.patch(
                f"/api/attendance/sessions/{session.id}/",
                {"notes": "Unauthorized edit"},
                format="json",
            )
            invalid_reopen = self.client.post(
                f"/api/attendance/sessions/{session.id}/reopen/",
                {"duration_hours": 2},
                format="json",
            )
            reopened = self.client.post(
                f"/api/attendance/sessions/{session.id}/reopen/",
                {"duration_hours": 1},
                format="json",
            )

        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["status"], "locked")
        self.assertEqual(denied_edit.status_code, 403)
        self.assertEqual(reopened.status_code, 200, reopened.data)
        self.assertEqual(reopened.data["status"], AttendanceSession.REOPENED)
        self.assertEqual(invalid_reopen.status_code, 400)

        still_open_at = datetime(
            2026, 1, 4, 0, 30, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=still_open_at,
        ):
            allowed_edit = self.client.patch(
                f"/api/attendance/sessions/{session.id}/",
                {"notes": "Approved correction"},
                format="json",
            )

        self.assertEqual(allowed_edit.status_code, 200, allowed_edit.data)
        self.assertEqual(allowed_edit.data["status"], AttendanceSession.REOPENED)

        expired_reopen_at = datetime(
            2026, 1, 4, 1, 2, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=expired_reopen_at,
        ):
            locked_detail = self.client.get(
                f"/api/attendance/sessions/{session.id}/"
            )
            denied_after_expiry = self.client.patch(
                f"/api/attendance/sessions/{session.id}/",
                {"notes": "Late correction"},
                format="json",
            )

        self.assertEqual(locked_detail.data["status"], "locked")
        self.assertEqual(denied_after_expiry.status_code, 403)


class SundaySchoolSessionExpiryApiTests(APITestCase):
    def setUp(self):
        user_model = get_user_model()
        self.super_user = user_model.objects.create_user(
            username="session-admin@example.com",
            email="session-admin@example.com",
        )
        AdminAccount.objects.create(
            user=self.super_user,
            role=AdminAccount.SUPER_ADMIN,
        )
        self.super_token = Token.objects.create(user=self.super_user).key
        self.teacher_user = user_model.objects.create_user(
            username="teacher@example.com",
            email="teacher@example.com",
        )
        self.teacher_account = AdminAccount.objects.create(
            user=self.teacher_user,
            role=AdminAccount.SUNDAY_SCHOOL_TEACHER,
        )
        self.teacher_token = Token.objects.create(user=self.teacher_user).key
        self.sunday_class = SundaySchoolClass.objects.create(name="Toddlers")
        SundaySchoolClassTeacher.objects.create(
            sunday_school_class=self.sunday_class,
            teacher=self.teacher_account,
        )
        self.session = SundaySchoolSession.objects.create(
            sunday_school_class=self.sunday_class,
            date=date(2026, 1, 4),
            created_by=self.super_user,
        )

    def test_teacher_can_view_expired_session_read_only(self):
        monday_morning = datetime(
            2026, 1, 5, 5, 0, tzinfo=datetime_timezone.utc
        )
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {self.teacher_token}"
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=monday_morning,
        ):
            list_response = self.client.get("/api/sunday-school/sessions/")
            class_list_response = self.client.get("/api/sunday-school/classes/")
            detail_response = self.client.get(
                f"/api/sunday-school/sessions/{self.session.id}/"
            )
            roster_response = self.client.get(
                f"/api/sunday-school/sessions/{self.session.id}/roster/"
            )
            class_roster_response = self.client.get(
                f"/api/sunday-school/classes/{self.sunday_class.id}/roster/"
            )
            edit_response = self.client.post(
                f"/api/sunday-school/sessions/{self.session.id}/entries/",
                {"member_id": 1, "status": "present"},
                format="json",
            )
            reopen_response = self.client.post(
                f"/api/sunday-school/sessions/{self.session.id}/reopen/",
                {"duration_hours": 4},
                format="json",
            )
            self.client.credentials(
                HTTP_AUTHORIZATION=f"Token {self.super_token}"
            )
            denied_super_admin_edit = self.client.patch(
                f"/api/sunday-school/sessions/{self.session.id}/",
                {"date": "2026-01-04"},
                format="json",
            )

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(class_list_response.status_code, 200)
        self.assertEqual(class_list_response.data[0]["id"], self.sunday_class.id)
        self.assertEqual(list_response.data[0]["status"], SundaySchoolSession.LOCKED)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.data["status"], SundaySchoolSession.LOCKED)
        self.assertEqual(roster_response.status_code, 200)
        self.assertEqual(class_roster_response.status_code, 200)
        self.assertEqual(edit_response.status_code, 403)
        self.assertEqual(reopen_response.status_code, 403)
        self.assertEqual(denied_super_admin_edit.status_code, 403)

    def test_submitted_session_is_also_locked_for_teacher_after_sunday(self):
        self.session.status = SundaySchoolSession.SUBMITTED
        self.session.save(update_fields=("status",))
        monday_morning = datetime(
            2026, 1, 5, 5, 0, tzinfo=datetime_timezone.utc
        )
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {self.teacher_token}"
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=monday_morning,
        ):
            response = self.client.get("/api/sunday-school/sessions/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data[0]["status"], SundaySchoolSession.LOCKED)

    def test_super_admin_can_reopen_an_expired_session_for_limited_duration(self):
        monday_morning = datetime(
            2026, 1, 5, 5, 0, tzinfo=datetime_timezone.utc
        )
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {self.super_token}"
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=monday_morning,
        ):
            response = self.client.post(
                f"/api/sunday-school/sessions/{self.session.id}/reopen/",
                {"duration_hours": 4},
                format="json",
            )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["status"], SundaySchoolSession.REOPENED)
        self.assertIsNotNone(response.data["reopened_until"])
        self.session.refresh_from_db()
        self.assertEqual(self.session.reopened_by_id, self.super_user.id)

    def test_assigned_teacher_can_edit_reopened_session_until_it_expires(self):
        member = Member.objects.create(
            first_name="Reopened",
            last_name="Member",
            gender="Female",
            date_of_birth=date(2000, 1, 1),
            category="Adult",
        )
        enrollment = SundaySchoolEnrollment.objects.create(
            member=member,
            sunday_school_class=self.sunday_class,
        )
        SundaySchoolEnrollment.objects.filter(pk=enrollment.pk).update(
            enrolled_at=datetime(
                2026,
                1,
                1,
                tzinfo=datetime_timezone.utc,
            )
        )
        reopen_time = datetime(
            2026, 1, 5, 5, 0, tzinfo=datetime_timezone.utc
        )
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {self.super_token}"
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=reopen_time,
        ):
            reopened = self.client.post(
                f"/api/sunday-school/sessions/{self.session.id}/reopen/",
                {"duration_hours": 1},
                format="json",
            )

        self.assertEqual(reopened.status_code, 200, reopened.data)

        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {self.teacher_token}"
        )
        within_window = datetime(
            2026, 1, 5, 5, 30, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=within_window,
        ):
            edit_response = self.client.post(
                f"/api/sunday-school/sessions/{self.session.id}/entries/",
                {"member_id": member.id, "status": "present"},
                format="json",
            )
        self.assertEqual(edit_response.status_code, 200, edit_response.data)

        after_window = datetime(
            2026, 1, 5, 6, 1, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=after_window,
        ):
            locked_detail = self.client.get(
                f"/api/sunday-school/sessions/{self.session.id}/"
            )
            denied_edit = self.client.post(
                f"/api/sunday-school/sessions/{self.session.id}/entries/",
                {"member_id": member.id, "status": "absent"},
                format="json",
            )

        self.assertEqual(locked_detail.data["status"], SundaySchoolSession.LOCKED)
        self.assertEqual(denied_edit.status_code, 403)
