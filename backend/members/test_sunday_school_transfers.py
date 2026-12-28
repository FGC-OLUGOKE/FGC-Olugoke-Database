from datetime import date, datetime, timezone as datetime_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import (
    AdminAccount,
    Department,
    Member,
    SundaySchoolAttendanceEntry,
    SundaySchoolClass,
    SundaySchoolClassTeacher,
    SundaySchoolEnrollment,
    SundaySchoolSession,
)


class SundaySchoolTransferApiTests(APITestCase):
    def setUp(self):
        user_model = get_user_model()
        self.admin_user = user_model.objects.create_user(
            username="transfer-admin@example.com",
            email="transfer-admin@example.com",
        )
        AdminAccount.objects.create(
            user=self.admin_user,
            role=AdminAccount.SUPER_ADMIN,
        )
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {Token.objects.create(user=self.admin_user).key}"
        )

        self.source = SundaySchoolClass.objects.create(name="Children")
        self.destination = SundaySchoolClass.objects.create(name="Children")
        self.member_to_transfer = self.create_member("Amina")
        self.member_to_keep = self.create_member("Bola")
        self.source_enrollment = SundaySchoolEnrollment.objects.create(
            member=self.member_to_transfer,
            sunday_school_class=self.source,
        )
        SundaySchoolEnrollment.objects.create(
            member=self.member_to_keep,
            sunday_school_class=self.source,
        )
        self.teacher_user = user_model.objects.create_user(
            username="teacher@example.com",
            email="teacher@example.com",
        )
        self.teacher = AdminAccount.objects.create(
            user=self.teacher_user,
            role=AdminAccount.SUNDAY_SCHOOL_TEACHER,
            has_sunday_school_teacher=True,
        )
        self.source_teacher = SundaySchoolClassTeacher.objects.create(
            sunday_school_class=self.source,
            teacher=self.teacher,
        )
        self.historical_session = SundaySchoolSession.objects.create(
            sunday_school_class=self.source,
            date=date(2025, 1, 5),
            created_by=self.admin_user,
        )
        self.historical_entry = SundaySchoolAttendanceEntry.objects.create(
            session=self.historical_session,
            member=self.member_to_transfer,
            status=SundaySchoolAttendanceEntry.PRESENT,
            recorded_by=self.admin_user,
        )

    def create_member(self, first_name):
        return Member.objects.create(
            first_name=first_name,
            last_name="Student",
            gender="Female",
            date_of_birth=date(2010, 1, 1),
            category="Children",
        )

    def transfer_url(self, destination=None):
        return (
            f"/api/sunday-school/classes/"
            f"{(destination or self.destination).id}/transfers/"
        )

    def test_selective_transfer_moves_only_requested_members_and_optional_teacher(self):
        response = self.client.post(
            self.transfer_url(),
            {
                "source_class_id": self.source.id,
                "member_ids": [self.member_to_transfer.id],
                "transfer_teacher": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(
            response.data["transferred_member_ids"],
            [self.member_to_transfer.id],
        )
        self.assertTrue(response.data["teacher_transferred"])

        self.source_enrollment.refresh_from_db()
        self.assertFalse(self.source_enrollment.is_active)
        self.assertTrue(
            SundaySchoolEnrollment.objects.filter(
                member=self.member_to_transfer,
                sunday_school_class=self.destination,
                is_active=True,
            ).exists()
        )
        self.assertTrue(
            SundaySchoolEnrollment.objects.filter(
                member=self.member_to_keep,
                sunday_school_class=self.source,
                is_active=True,
            ).exists()
        )
        self.assertFalse(
            SundaySchoolClassTeacher.objects.filter(
                sunday_school_class=self.source,
                teacher=self.teacher,
            ).exists()
        )
        self.assertTrue(
            SundaySchoolClassTeacher.objects.filter(
                sunday_school_class=self.destination,
                teacher=self.teacher,
            ).exists()
        )
        self.assertTrue(
            SundaySchoolSession.objects.filter(
                pk=self.historical_session.pk,
                sunday_school_class=self.source,
            ).exists()
        )
        self.assertTrue(
            SundaySchoolAttendanceEntry.objects.filter(
                pk=self.historical_entry.pk,
                member=self.member_to_transfer,
                session=self.historical_session,
            ).exists()
        )

    def test_transfer_rejects_nonempty_destination_without_changing_source(self):
        destination_member = self.create_member("Dara")
        SundaySchoolEnrollment.objects.create(
            member=destination_member,
            sunday_school_class=self.destination,
        )

        response = self.client.post(
            self.transfer_url(),
            {
                "source_class_id": self.source.id,
                "member_ids": [self.member_to_transfer.id],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.source_enrollment.refresh_from_db()
        self.assertTrue(self.source_enrollment.is_active)

    def test_teacher_stays_with_source_unless_explicitly_selected(self):
        response = self.client.post(
            self.transfer_url(),
            {
                "source_class_id": self.source.id,
                "member_ids": [self.member_to_transfer.id],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertFalse(response.data["teacher_transferred"])
        self.assertTrue(
            SundaySchoolClassTeacher.objects.filter(
                sunday_school_class=self.source,
                teacher=self.teacher,
            ).exists()
        )
        self.assertFalse(
            SundaySchoolClassTeacher.objects.filter(
                sunday_school_class=self.destination,
                teacher=self.teacher,
            ).exists()
        )

    def test_empty_class_cannot_start_new_attendance(self):
        empty_class = SundaySchoolClass.objects.create(name="Empty class")
        sunday_morning = datetime(
            2026, 1, 4, 8, 0, tzinfo=datetime_timezone.utc
        )
        with patch(
            "members.attendance_scheduling.timezone.now",
            return_value=sunday_morning,
        ):
            response = self.client.post(
                "/api/sunday-school/sessions/",
                {
                    "class_id": empty_class.id,
                    "date": "2026-01-04",
                },
                format="json",
            )

        self.assertEqual(response.status_code, 400, response.data)
        self.assertIn("class_id", response.data)
        self.assertFalse(
            SundaySchoolSession.objects.filter(
                sunday_school_class=empty_class,
            ).exists()
        )


class CombinedTeacherAccessApiTests(APITestCase):
    def test_combined_admin_can_access_only_assigned_sunday_school_class(self):
        user_model = get_user_model()
        department = Department.objects.create(name="Choir")
        user = user_model.objects.create_user(
            username="combined@example.com",
            email="combined@example.com",
        )
        account = AdminAccount.objects.create(
            user=user,
            role=AdminAccount.DEPARTMENT_ADMIN,
            department=department,
            has_sunday_school_teacher=True,
        )
        assigned_class = SundaySchoolClass.objects.create(name="Assigned")
        other_class = SundaySchoolClass.objects.create(name="Other")
        SundaySchoolClassTeacher.objects.create(
            sunday_school_class=assigned_class,
            teacher=account,
        )
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {Token.objects.create(user=user).key}"
        )

        response = self.client.get("/api/sunday-school/classes/")

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([item["id"] for item in response.data], [assigned_class.id])
        self.assertNotIn(other_class.id, [item["id"] for item in response.data])
