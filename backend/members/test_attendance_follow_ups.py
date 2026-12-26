from datetime import date, timedelta

from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import (
    AdminAccount,
    AttendanceEntry,
    AttendanceFollowUp,
    AttendanceSession,
    Department,
    Member,
)
from .attendance_scheduling import lagos_now


class AttendanceFollowUpApiTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username="super@example.com",
            email="super@example.com",
            password="secure-pass",
        )
        AdminAccount.objects.create(
            user=self.user,
            role=AdminAccount.SUPER_ADMIN,
        )
        token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

        self.member = Member.objects.create(
            first_name="Ada",
            last_name="Member",
            gender="Female",
            date_of_birth=date(2000, 1, 1),
            category="Adult",
        )
        today = lagos_now().date()
        days_since_sunday = (today.weekday() + 1) % 7 or 7
        latest_sunday = today - timedelta(days=days_since_sunday)
        self.sundays = [
            latest_sunday - timedelta(days=7 * offset)
            for offset in range(3)
        ]

    def create_session(
        self,
        session_date,
        stage,
        status,
        entry_status=None,
        member=None,
    ):
        session = AttendanceSession.objects.create(
            date=session_date,
            service_type=AttendanceSession.SUNDAY,
            stage=stage,
            status=status,
            created_by=self.user,
        )
        if entry_status:
            AttendanceEntry.objects.create(
                session=session,
                member=member or self.member,
                status=entry_status,
                recorded_by=self.user,
            )
        return session

    def create_three_absent_sundays(self):
        for session_date in self.sundays:
            self.create_session(
                session_date,
                AttendanceSession.PRE_SERMON,
                AttendanceSession.SUBMITTED,
                AttendanceEntry.ABSENT,
            )
            self.create_session(
                session_date,
                AttendanceSession.POST_SERMON,
                AttendanceSession.SUBMITTED,
                AttendanceEntry.ABSENT,
            )

    def test_lists_members_absent_for_three_completed_sundays(self):
        self.create_three_absent_sundays()

        response = self.client.get("/api/attendance/follow-ups/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["threshold"], 3)
        self.assertEqual(len(response.data["cases"]), 1)
        case = response.data["cases"][0]
        self.assertEqual(case["member"]["id"], self.member.id)
        self.assertEqual(case["consecutive_absences"], 3)
        self.assertEqual(case["status"], "needs_contact")
        self.assertEqual(case["trigger_date"], self.sundays[0].isoformat())

    def test_incomplete_or_present_sunday_does_not_count_as_absent(self):
        for session_date in self.sundays[1:]:
            self.create_session(
                session_date,
                AttendanceSession.PRE_SERMON,
                AttendanceSession.SUBMITTED,
                AttendanceEntry.ABSENT,
            )
            self.create_session(
                session_date,
                AttendanceSession.POST_SERMON,
                AttendanceSession.SUBMITTED,
                AttendanceEntry.ABSENT,
            )

        self.create_session(
            self.sundays[0],
            AttendanceSession.PRE_SERMON,
            AttendanceSession.SUBMITTED,
            AttendanceEntry.ABSENT,
        )
        self.create_session(
            self.sundays[0],
            AttendanceSession.POST_SERMON,
            AttendanceSession.DRAFT,
            AttendanceEntry.ABSENT,
        )

        response = self.client.get("/api/attendance/follow-ups/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["cases"], [])

    def test_present_in_either_service_stage_breaks_absence_streak(self):
        self.create_three_absent_sundays()
        AttendanceEntry.objects.filter(
            session__date=self.sundays[0],
            session__stage=AttendanceSession.POST_SERMON,
            member=self.member,
        ).update(status=AttendanceEntry.PRESENT)

        response = self.client.get("/api/attendance/follow-ups/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["cases"], [])

    def test_missing_member_record_does_not_count_as_an_absence(self):
        for session_date in self.sundays[1:]:
            self.create_session(
                session_date,
                AttendanceSession.PRE_SERMON,
                AttendanceSession.SUBMITTED,
                AttendanceEntry.ABSENT,
            )
            self.create_session(
                session_date,
                AttendanceSession.POST_SERMON,
                AttendanceSession.SUBMITTED,
                AttendanceEntry.ABSENT,
            )

        self.create_session(
            self.sundays[0],
            AttendanceSession.PRE_SERMON,
            AttendanceSession.SUBMITTED,
        )
        self.create_session(
            self.sundays[0],
            AttendanceSession.POST_SERMON,
            AttendanceSession.SUBMITTED,
        )

        response = self.client.get("/api/attendance/follow-ups/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["cases"], [])

    def test_contact_action_is_saved_and_returned_in_the_queue(self):
        self.create_three_absent_sundays()

        response = self.client.get("/api/attendance/follow-ups/")
        case = response.data["cases"][0]
        response = self.client.post(
            "/api/attendance/follow-ups/",
            {
                "member_id": self.member.id,
                "trigger_date": case["trigger_date"],
                "note": "Called and checked in.",
                "next_follow_up_date": "2027-01-03",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        follow_up = AttendanceFollowUp.objects.get(member=self.member)
        self.assertEqual(follow_up.note, "Called and checked in.")
        self.assertEqual(follow_up.contacted_by, self.user)
        self.assertEqual(follow_up.next_follow_up_date, date(2027, 1, 3))

        response = self.client.get("/api/attendance/follow-ups/")
        self.assertEqual(response.data["cases"][0]["status"], "contacted")
        self.assertEqual(response.data["summary"]["contacted"], 1)

    def test_category_admin_only_sees_members_in_their_category(self):
        youth_member = Member.objects.create(
            first_name="Ben",
            last_name="Member",
            gender="Male",
            date_of_birth=date(2000, 1, 1),
            category="Youth",
        )
        self.create_three_absent_sundays()
        for session in AttendanceSession.objects.filter(
            date__in=self.sundays,
            service_type=AttendanceSession.SUNDAY,
        ):
            AttendanceEntry.objects.create(
                session=session,
                member=youth_member,
                status=AttendanceEntry.ABSENT,
                recorded_by=self.user,
            )

        category_user = get_user_model().objects.create_user(
            username="adult@example.com",
            email="adult@example.com",
            password="secure-pass",
        )
        AdminAccount.objects.create(
            user=category_user,
            role=AdminAccount.CATEGORY_ADMIN,
            category="Adult",
        )
        token = Token.objects.create(user=category_user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

        response = self.client.get("/api/attendance/follow-ups/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [case["member"]["id"] for case in response.data["cases"]],
            [self.member.id],
        )

    def test_department_admin_cannot_access_follow_ups(self):
        department_user = get_user_model().objects.create_user(
            username="department@example.com",
            email="department@example.com",
            password="secure-pass",
        )
        AdminAccount.objects.create(
            user=department_user,
            role=AdminAccount.DEPARTMENT_ADMIN,
            department=Department.objects.create(name="Choir"),
        )
        token = Token.objects.create(user=department_user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

        response = self.client.get("/api/attendance/follow-ups/")

        self.assertEqual(response.status_code, 403)
