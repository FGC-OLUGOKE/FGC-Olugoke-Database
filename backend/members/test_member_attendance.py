from datetime import date, datetime

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import (
    AdminAccount,
    AttendanceEntry,
    AttendanceSession,
    Department,
    Member,
    SundaySchoolAttendanceEntry,
    SundaySchoolClass,
    SundaySchoolEnrollment,
    SundaySchoolSession,
)
from .serializers import AttendanceMemberSerializer, MemberSerializer


class MemberAttendanceApiTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(
            username="super@example.com",
            email="super@example.com",
            password="secure-pass",
        )
        AdminAccount.objects.create(user=user, role=AdminAccount.SUPER_ADMIN)
        token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

        self.member = Member.objects.create(
            first_name="Ada",
            last_name="Member",
            gender="Female",
            date_of_birth=date(2000, 1, 1),
            category="Adult",
        )
        self.user = user

    def test_returns_monthly_service_and_sunday_school_records(self):
        service = AttendanceSession.objects.create(
            date=date(2025, 6, 1),
            service_type=AttendanceSession.SUNDAY,
            stage=AttendanceSession.PRE_SERMON,
            status=AttendanceSession.SUBMITTED,
            created_by=self.user,
        )
        AttendanceEntry.objects.create(
            session=service,
            member=self.member,
            status=AttendanceEntry.PRESENT,
            recorded_by=self.user,
        )
        unrecorded_service = AttendanceSession.objects.create(
            date=date(2025, 6, 8),
            service_type=AttendanceSession.TUESDAY,
            status=AttendanceSession.DRAFT,
            created_by=self.user,
        )

        sunday_class = SundaySchoolClass.objects.create(name="Children")
        enrollment = SundaySchoolEnrollment.objects.create(
            member=self.member,
            sunday_school_class=sunday_class,
        )
        SundaySchoolEnrollment.objects.filter(pk=enrollment.pk).update(
            enrolled_at=timezone.make_aware(datetime(2025, 5, 1, 8)),
        )
        school_session = SundaySchoolSession.objects.create(
            sunday_school_class=sunday_class,
            date=date(2025, 6, 1),
            status=SundaySchoolSession.SUBMITTED,
            created_by=self.user,
        )
        SundaySchoolAttendanceEntry.objects.create(
            session=school_session,
            member=self.member,
            status=SundaySchoolAttendanceEntry.ABSENT,
            recorded_by=self.user,
        )
        SundaySchoolSession.objects.create(
            sunday_school_class=sunday_class,
            date=date(2025, 6, 8),
            status=SundaySchoolSession.OPEN,
            created_by=self.user,
        )

        response = self.client.get(
            f"/api/members/{self.member.id}/attendance/?month=2025-06",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["month"], "2025-06")
        self.assertTrue(response.data["sunday_school_available"])
        self.assertEqual(
            [
                (record["date"], record["attendance_status"])
                for record in response.data["church_services"]
            ],
            [
                (date(2025, 6, 1), "present"),
                (date(2025, 6, 8), "not_recorded"),
            ],
        )
        self.assertEqual(
            [
                (record["date"], record["attendance_status"])
                for record in response.data["sunday_school"]
            ],
            [
                (date(2025, 6, 1), "absent"),
                (date(2025, 6, 8), "not_recorded"),
            ],
        )
        self.assertEqual(
            response.data["church_services"][1]["session_status"],
            AttendanceSession.DRAFT,
        )
        self.assertEqual(
            response.data["church_services"][1]["effective_status"],
            "locked",
        )

    def test_rejects_invalid_month_format(self):
        response = self.client.get(
            f"/api/members/{self.member.id}/attendance/?month=2025-13",
        )

        self.assertEqual(response.status_code, 400)

    def test_member_serializers_do_not_expose_membership_id(self):
        self.assertNotIn("membershipId", MemberSerializer(self.member).data)
        self.assertNotIn(
            "membership_id",
            AttendanceMemberSerializer(self.member).data,
        )

    def test_member_access_remains_scoped_for_department_admin(self):
        department_user = get_user_model().objects.create_user(
            username="department@example.com",
            email="department@example.com",
            password="secure-pass",
        )
        department = Department.objects.create(name="Choir")
        AdminAccount.objects.create(
            user=department_user,
            role=AdminAccount.DEPARTMENT_ADMIN,
            department=department,
        )
        token = Token.objects.create(user=department_user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

        response = self.client.get(
            f"/api/members/{self.member.id}/attendance/?month=2025-06",
        )

        self.assertEqual(response.status_code, 404)
