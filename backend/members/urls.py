
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AdminAccountViewSet,
    AnnouncementViewSet,
    ApprovalRequestViewSet,
    AttendanceRecordViewSet,
    AttendanceFollowUpsView,
    ChurchEventViewSet,
    DepartmentReportViewSet,
    DepartmentViewSet,
    MemberViewSet,
    AttendanceSessionViewSet,
    AttendanceRecordViewSet,
    NotificationViewSet,
    PastorateViewSet,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    activity_log,
    change_password,
    change_profile_photo,
    confirm_password_reset,
    scheduled_attendance_sessions,
    health,
    login,
    logout,
    me,
    membership_growth,
    request_password_reset,
    set_password,
    upload_profile_photo,
    SundaySchoolClassViewSet,
    SundaySchoolSessionViewSet,
)

router = DefaultRouter()

router.register("members", MemberViewSet, basename="member")
router.register("departments", DepartmentViewSet, basename="department")
router.register("pastorates", PastorateViewSet, basename="pastorate")
router.register("users", AdminAccountViewSet, basename="user")
router.register("announcements", AnnouncementViewSet, basename="announcement")
router.register("department-reports", DepartmentReportViewSet, basename="department-report")
router.register("attendance/sessions", AttendanceSessionViewSet, basename="attendance-session")
router.register("events", ChurchEventViewSet, basename="event")
router.register("approval-requests", ApprovalRequestViewSet, basename="approval-request")
router.register("notifications", NotificationViewSet, basename="notification")
router.register("sunday-school/classes",SundaySchoolClassViewSet,basename="sunday-school-class",)
router.register("sunday-school/sessions",SundaySchoolSessionViewSet,basename="sunday-school-session",)

urlpatterns = [
    path("auth/login/", login),
    path("auth/logout/", logout),
    path("auth/password-reset/request/", request_password_reset),
    path("auth/password-reset/confirm/<str:token>/", confirm_password_reset),
    path("auth/set-password/", set_password),
    path("auth/change-password/", change_password),
    path("auth/profile-photo/", change_profile_photo),
    path("photos/upload/", upload_profile_photo),
    path("auth/password-reset/", PasswordResetRequestView.as_view()),
    path("auth/password-reset/confirm/", PasswordResetConfirmView.as_view()),
    path("me/", me),
    path("membership-growth/", membership_growth),
    path("activity-log/", activity_log),
    path("health/", health),
    path("attendance/sessions/scheduled/", scheduled_attendance_sessions),
    path("attendance/follow-ups/", AttendanceFollowUpsView.as_view()),
    path("", include(router.urls)),
]
