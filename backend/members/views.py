import uuid
import hashlib
import logging
import secrets

from datetime import date, timedelta
from PIL import Image, UnidentifiedImageError
from supabase import create_client

from django.contrib.auth import authenticate, get_user_model
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.utils.encoding import force_bytes
from django.utils.dateparse import parse_date
from django.utils.http import urlsafe_base64_encode
from django.utils import timezone
from django.core.mail import send_mail
from django.contrib.auth.password_validation import validate_password
from django.db.models import Count, Q, Prefetch
from django.db import transaction

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework import permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError

from .models import (
    ActivityLog,
    AdminAccount,
    Announcement,
    ApprovalRequest,
    AttendanceRecord,
    AttendanceSession,
    AttendanceEntry,
    AttendanceGuest,
    AttendanceAuditLog,
    AttendanceFollowUp,
    Category,
    ChurchEvent,
    Department,
    DepartmentReport,
    Member,
    Notification,
    Pastorate,
    PasswordResetToken,
    SundaySchoolClass,
    SundaySchoolClassTeacher,
    SundaySchoolEnrollment,
    SundaySchoolSession,
    SundaySchoolAttendanceEntry,
    SundaySchoolGuest,
)
from .email_backend import BrevoTemplateEmailMessage
from .email_notifications import send_admin_account_created_email

from .serializers import (
    ActivityLogSerializer,
    AdminAccountSerializer,
    AnnouncementSerializer,
    ApprovalRequestSerializer,
    AttendanceRecordSerializer,
    AttendanceSessionSerializer,
    AttendanceEntrySerializer,
    AttendanceMemberSerializer,
    AttendanceGuestSerializer,
    AttendanceAuditLogSerializer,
    ChurchEventSerializer,
    DepartmentReportSerializer,
    DepartmentSerializer,
    MemberSerializer,
    NotificationSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    PastorateSerializer,
    SundaySchoolClassSerializer,
    SundaySchoolEnrollmentSerializer,
    SundaySchoolSessionSerializer,
    SundaySchoolAttendanceEntrySerializer,
    SundaySchoolGuestSerializer,
)
from .attendance_scheduling import (
    DEFAULT_REOPEN_DURATION_HOURS,
    create_scheduled_attendance_sessions,
    effective_session_status,
    ensure_sunday_school_session,
    is_session_editable,
    is_sunday_school_window_open,
    lagos_now,
    reopen_expiry,
)

logger = logging.getLogger(__name__)


@api_view(["GET"])
@permission_classes([AllowAny])
def scheduled_attendance_sessions(request):
    cron_secret = settings.CRON_SECRET
    authorization = request.headers.get("Authorization", "")
    supplied_secret = authorization.removeprefix("Bearer ").strip()

    if not cron_secret:
        return Response(
            {"detail": "The attendance scheduler is not configured."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    if not secrets.compare_digest(supplied_secret, cron_secret):
        return Response(
            {"detail": "Invalid scheduler authorization."},
            status=status.HTTP_403_FORBIDDEN,
        )

    super_admin = AdminAccount.objects.filter(
        role=AdminAccount.SUPER_ADMIN,
    ).select_related("user").first()

    if not super_admin:
        logger.error("Scheduled attendance could not run: no Super Admin exists.")
        return Response(
            {"detail": "No Super Admin is available to own scheduled sessions."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    return Response(
        create_scheduled_attendance_sessions(super_admin.user),
        status=status.HTTP_200_OK,
    )


def account_for(user):
    try: return user.admin_account
    except AdminAccount.DoesNotExist: return None

def is_sunday_school_teacher(account):
    return bool(
        account
        and (
            account.role == AdminAccount.SUNDAY_SCHOOL_TEACHER
            or account.has_sunday_school_teacher
        )
    )

def is_super_admin(user):
    account = account_for(user)
    return bool(account and account.role == AdminAccount.SUPER_ADMIN)

def is_category_admin(user):
    account = account_for(user)
    return bool(account and account.role == AdminAccount.CATEGORY_ADMIN)

def is_read_only_admin(user):
    account = account_for(user)
    return bool(account and account.role in (AdminAccount.MANAGING_DEPARTMENTS, AdminAccount.PASTORATE))

def assigned_departments(account):
    if account.role == AdminAccount.DEPARTMENT_ADMIN:
        return Department.objects.filter(pk=account.department_id)
    if account.role == AdminAccount.PASTORATE and account.pastorate_id:
        return account.departments.filter(pastorate_id=account.pastorate_id)
    return account.departments.all()

def can_manage_department(account, department):
    return account.role == AdminAccount.SUPER_ADMIN or assigned_departments(account).filter(pk=getattr(department, "pk", department)).exists()

def log_activity(user, description, department=None):
    ActivityLog.objects.create(admin=user, description=description, department=department)

def notify(user, title, message):
    Notification.objects.create(recipient=user, title=title, message=message)

class IsApplicationAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        account = account_for(request.user)
        return bool(
            request.user
            and request.user.is_authenticated
            and account
            and account.role != AdminAccount.SUNDAY_SCHOOL_TEACHER
        )


class IsAuthenticatedAdminAccount(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and account_for(request.user)
        )

class SuperAdminOnly(permissions.BasePermission):
    def has_permission(self, request, view): return is_super_admin(request.user)

class PastorateAdminOnly(permissions.BasePermission):
    def has_permission(self, request, view):
        account = account_for(request.user)
        return bool(account and account.role in (AdminAccount.SUPER_ADMIN, AdminAccount.PASTORATE))

class NonCategoryAdmin(permissions.BasePermission):
    def has_permission(self, request, view): return not is_category_admin(request.user)

class ReadOnlyManagingAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        return request.method in permissions.SAFE_METHODS or not is_read_only_admin(request.user)

class DepartmentWriteScope(permissions.BasePermission):
    def has_permission(self, request, view):
        account = account_for(request.user)
        if account.role == AdminAccount.SUPER_ADMIN:
            return True
        if account.role != AdminAccount.PASTORATE:
            return False
        if view.action == "create":
            return True
        department_id = view.kwargs.get(view.lookup_field, view.kwargs.get("pk"))
        return account.departments.filter(pk=department_id).exists()

class DepartmentViewSet(viewsets.ModelViewSet):
    queryset = Department.objects.all(); serializer_class = DepartmentSerializer; permission_classes = (IsApplicationAdmin, NonCategoryAdmin)
    def get_queryset(self):
        account = account_for(self.request.user)
        queryset = Department.objects.select_related("pastorate").prefetch_related(
            "members",
            "admins__user",
            "pastorate_admins__user",
        ).annotate(member_count=Count("members", distinct=True))
        if account.role == AdminAccount.MANAGING_DEPARTMENTS:
            return queryset
        if account.role == AdminAccount.PASTORATE:
            return queryset.filter(pastorate_id=account.pastorate_id)
        if account.role == AdminAccount.DEPARTMENT_ADMIN:
            return queryset.filter(pk=account.department_id)
        if account.role == AdminAccount.CATEGORY_ADMIN:
            return queryset.filter(members__category=account.category).distinct()
        return queryset
    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsApplicationAdmin()]
        return [IsApplicationAdmin(), DepartmentWriteScope()] if account_for(self.request.user).role == AdminAccount.PASTORATE else [IsApplicationAdmin(), SuperAdminOnly()]

    def perform_create(self, serializer):
        account = account_for(self.request.user)
        if account.role == AdminAccount.PASTORATE:
            if not account.pastorate_id:
                raise PermissionDenied("This Pastorate Admin is not assigned to a pastorate.")
            department = serializer.save(pastorate=account.pastorate)
            account.departments.add(department)
            log_activity(self.request.user, f"Created department {department.name}", department)
            return
        department = serializer.save(
            pastorate=serializer.validated_data.get("pastorate")
            or Pastorate.objects.get_or_create(name="General Pastorate")[0]
        )
        log_activity(self.request.user, f"Created department {department.name}", department)

    def perform_update(self, serializer):
        account = account_for(self.request.user)
        if account.role == AdminAccount.PASTORATE:
            department = self.get_object()
            if department.pastorate_id != account.pastorate_id:
                raise PermissionDenied("You may only manage departments in your pastorate.")
            requested_pastorate = serializer.validated_data.get("pastorate", department.pastorate)
            if requested_pastorate.pk != account.pastorate_id:
                raise PermissionDenied("You may not move a department to another pastorate.")
        department = serializer.save()
        log_activity(self.request.user, f"Updated department {department.name}", department)

    def perform_destroy(self, instance):
        account = account_for(self.request.user)
        if account.role == AdminAccount.PASTORATE and instance.pastorate_id != account.pastorate_id:
            raise PermissionDenied("You may only manage departments in your pastorate.")
        name = instance.name
        instance.delete()
        log_activity(self.request.user, f"Deleted department {name}")


class PastorateViewSet(viewsets.ModelViewSet):
    serializer_class = PastorateSerializer
    permission_classes = (IsApplicationAdmin,)
    queryset = Pastorate.objects.all()

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsApplicationAdmin()]
        return [IsApplicationAdmin(), SuperAdminOnly()]

    def get_queryset(self):
        account = account_for(self.request.user)
        if account.role == AdminAccount.SUPER_ADMIN:
            return Pastorate.objects.all()
        if account.role == AdminAccount.PASTORATE:
            return Pastorate.objects.filter(pk=account.pastorate_id)
        return Pastorate.objects.none()

    def perform_destroy(self, instance):
        if instance.departments.exists():
            raise PermissionDenied("A pastorate with departments cannot be deleted.")
        instance.delete()

class MemberViewSet(viewsets.ModelViewSet):
    serializer_class = MemberSerializer; permission_classes = (IsApplicationAdmin,)
    def get_permissions(self):
        if self.action == "departments":
            return [IsApplicationAdmin()]
        return [IsApplicationAdmin(), ReadOnlyManagingAdmin()]
    def get_queryset(self):
        queryset = Member.objects.select_related("user").prefetch_related("departments").all(); account = account_for(self.request.user)
        if account.role in (AdminAccount.SUPER_ADMIN, AdminAccount.MANAGING_DEPARTMENTS, AdminAccount.PASTORATE):
            return queryset
        if account.role == AdminAccount.CATEGORY_ADMIN:
            return queryset.filter(category=account.category)
        return queryset.filter(departments__in=assigned_departments(account)).distinct()

    @action(detail=True, methods=("get",), url_path="attendance")
    def attendance(self, request, pk=None):
        member = self.get_object()
        month_value = request.query_params.get("month")
        if month_value:
            try:
                month_start = parse_date(f"{month_value}-01")
            except ValueError:
                month_start = None
            if not month_start or month_start.strftime("%Y-%m") != month_value:
                return Response(
                    {"detail": "month must use YYYY-MM format."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            month_start = lagos_now().date().replace(day=1)

        next_month = month_start.replace(day=28) + timedelta(days=4)
        month_end = next_month.replace(day=1) - timedelta(days=1)

        church_sessions = AttendanceSession.objects.filter(
            date__range=(month_start, month_end),
        ).order_by("date", "service_type", "stage").prefetch_related(
            Prefetch(
                "entries",
                queryset=AttendanceEntry.objects.filter(member=member),
            ),
        )
        church_records = []
        for session in church_sessions:
            entry = next(iter(session.entries.all()), None)
            church_records.append(
                {
                    "id": session.id,
                    "date": session.date,
                    "service_type": session.service_type,
                    "stage": session.stage,
                    "title": session.title,
                    "session_status": session.status,
                    "effective_status": effective_session_status(session),
                    "attendance_status": entry.status if entry else "not_recorded",
                }
            )

        account = account_for(request.user)
        sunday_school_available = (
            account.role == AdminAccount.SUPER_ADMIN
            or is_sunday_school_teacher(account)
        )
        sunday_school_records = []
        if sunday_school_available:
            enrollments = list(
                SundaySchoolEnrollment.objects.filter(
                    member=member,
                    enrolled_at__date__lte=month_end,
                )
                .filter(
                    Q(ended_at__isnull=True)
                    | Q(ended_at__date__gte=month_start)
                )
                .select_related("sunday_school_class")
            )
            class_ids = {enrollment.sunday_school_class_id for enrollment in enrollments}

            sessions = SundaySchoolSession.objects.filter(
                date__range=(month_start, month_end),
                sunday_school_class_id__in=class_ids,
            ).order_by("date", "sunday_school_class__name").select_related(
                "sunday_school_class",
            ).prefetch_related(
                Prefetch(
                    "attendance_entries",
                    queryset=SundaySchoolAttendanceEntry.objects.filter(
                        member=member,
                    ),
                ),
            )

            for session in sessions:
                enrolled_for_session = any(
                    enrollment.sunday_school_class_id
                    == session.sunday_school_class_id
                    and enrollment.enrolled_at.date() <= session.date
                    and (
                        enrollment.ended_at is None
                        or enrollment.ended_at.date() >= session.date
                    )
                    for enrollment in enrollments
                )
                if not enrolled_for_session:
                    continue

                entry = next(iter(session.attendance_entries.all()), None)
                sunday_school_records.append(
                    {
                        "id": session.id,
                        "date": session.date,
                        "class_name": session.sunday_school_class.name,
                        "session_status": session.status,
                        "effective_status": effective_session_status(session),
                        "attendance_status": (
                            entry.status if entry else "not_recorded"
                        ),
                    }
                )

        return Response(
            {
                "month": month_start.strftime("%Y-%m"),
                "church_services": church_records,
                "sunday_school": sunday_school_records,
                "sunday_school_available": sunday_school_available,
            }
        )

    def create(self, request, *args, **kwargs):
        if account_for(request.user).role == AdminAccount.PASTORATE:
            return Response({"detail": "Pastorate Admins cannot create ordinary member profiles."}, status=status.HTTP_403_FORBIDDEN)
        return super().create(request, *args, **kwargs)
    def perform_create(self, serializer):
        account = account_for(self.request.user)
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE):
            serializer.validated_data.pop("departments", None)
            member = serializer.save()
            member.departments.add(*assigned_departments(account))
        elif account.role == AdminAccount.CATEGORY_ADMIN:
            serializer.validated_data["category"] = account.category
            serializer.validated_data.pop("departments", None)
            member = serializer.save()
        else:
            member = serializer.save()
        member.worker = member.departments.exists()
        member.save(update_fields=("worker",))
        log_activity(self.request.user, f"Added new member {member.first_name} {member.last_name}")
    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        data = request.data.copy()
        account = account_for(request.user)
        if account.role == AdminAccount.PASTORATE:
            return Response({"detail": "Pastorate Admins cannot edit ordinary member profiles."}, status=status.HTTP_403_FORBIDDEN)
        
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE, AdminAccount.CATEGORY_ADMIN) and "departments" in request.data:
            data.pop("departments")
        if account.role == AdminAccount.CATEGORY_ADMIN:
            data["category"] = account.category
        
        instance = self.get_object()
        
        # Additional scope validation for updates
        if account.role == AdminAccount.CATEGORY_ADMIN and instance.category != account.category:
            return Response({"detail": "You can only update members in your category."}, status=status.HTTP_403_FORBIDDEN)
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE) and not instance.departments.filter(pk__in=assigned_departments(account)).exists():
            return Response({"detail": "You can only update members in your department."}, status=status.HTTP_403_FORBIDDEN)
        
        serializer = self.get_serializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return Response(serializer.data)
    def partial_update(self, request, *args, **kwargs):
        kwargs["partial"] = True
        return self.update(request, *args, **kwargs)
    def destroy(self, request, *args, **kwargs):
        account = account_for(request.user)
        if account.role == AdminAccount.PASTORATE:
            return Response({"detail": "Pastorate Admins cannot delete ordinary members."}, status=status.HTTP_403_FORBIDDEN)
        instance = self.get_object()
        
        # Scope validation for delete
        if account.role == AdminAccount.CATEGORY_ADMIN and instance.category != account.category:
            return Response({"detail": "You can only delete members in your category."}, status=status.HTTP_403_FORBIDDEN)
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE) and not instance.departments.filter(pk__in=assigned_departments(account)).exists():
            return Response({"detail": "You can only delete members in your department."}, status=status.HTTP_403_FORBIDDEN)
        
        return super().destroy(request, *args, **kwargs)
    def perform_update(self, serializer):
        member = serializer.save()
        member.worker = member.departments.exists()
        member.save(update_fields=("worker",))
        log_activity(self.request.user, f"Updated member {member.first_name} {member.last_name}")
    def perform_destroy(self, instance):
        name = str(instance); instance.delete(); log_activity(self.request.user, f"Deleted member {name}")
    @action(detail=True, methods=("patch",), url_path="departments")
    def departments(self, request, pk=None):
        account = account_for(request.user); add, remove = request.data.get("add"), request.data.get("remove")
        if account.role == AdminAccount.MANAGING_DEPARTMENTS:
            return Response({"detail": "Managing Departments accounts have read-only access."}, status=status.HTTP_403_FORBIDDEN)
        member = Member.objects.prefetch_related("departments").filter(pk=pk).first()
        if not member: return Response({"detail": "Member not found."}, status=status.HTTP_404_NOT_FOUND)
        if bool(add) == bool(remove): return Response({"detail": "Provide exactly one of 'add' or 'remove'."}, status=status.HTTP_400_BAD_REQUEST)
        
        # Scope validation for department assignment
        if account.role == AdminAccount.CATEGORY_ADMIN and member.category != account.category:
            return Response({"detail": "You can only manage members in your category."}, status=status.HTTP_403_FORBIDDEN)
        try: department = Department.objects.get(name=add or remove)
        except Department.DoesNotExist: return Response({"department": "Unknown department."}, status=status.HTTP_400_BAD_REQUEST)
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE) and not can_manage_department(account, department):
            return Response({"detail": "Department not found."}, status=status.HTTP_404_NOT_FOUND)
        if account.role == AdminAccount.CATEGORY_ADMIN: return Response({"detail": "Category Admins cannot manage department assignments."}, status=status.HTTP_403_FORBIDDEN)
        if remove and not member.departments.filter(pk=department.pk).exists():
            return Response({"detail": "The member is not assigned to this department."}, status=status.HTTP_400_BAD_REQUEST)
        if account.role == AdminAccount.DEPARTMENT_ADMIN:
            action_name = "add" if add else "remove"
            pending = ApprovalRequest.objects.filter(
                member=member,
                status=ApprovalRequest.PENDING,
                type=ApprovalRequest.EDIT,
                changes__departmentAction__department=department.name,
            ).exists()
            if pending:
                return Response({"detail": "A matching membership request is already pending."}, status=status.HTTP_400_BAD_REQUEST)
            approval = ApprovalRequest.objects.create(
                member=member,
                pastorate=department.pastorate,
                type=ApprovalRequest.EDIT,
                requested_by=request.user,
                changes={"departmentAction": {"action": action_name, "department": department.name}},
                reason=f"Request to {action_name} {member} {'to' if add else 'from'} {department.name}.",
            )
            for reviewer in AdminAccount.objects.filter(
                role=AdminAccount.PASTORATE,
                pastorate=department.pastorate,
            ).select_related("user"):
                notify(
                    reviewer.user,
                    "Membership request pending",
                    f"{request.user.get_full_name() or request.user.email} requested to {action_name} {member} in {department.name}.",
                )
            log_activity(request.user, f"Submitted membership {action_name} request for {member}", department)
            return Response(ApprovalRequestSerializer(approval).data, status=status.HTTP_201_CREATED)
        (member.departments.add if add else member.departments.remove)(department)
        member.worker = member.departments.exists()
        member.save(update_fields=("worker",))
        log_activity(request.user, f"{'Added' if add else 'Removed'} {member} {'to' if add else 'from'} {department.name}", department)
        return Response(MemberSerializer(member).data)

class AdminAccountViewSet(viewsets.ModelViewSet):
    serializer_class = AdminAccountSerializer; permission_classes = (SuperAdminOnly,)
    queryset = AdminAccount.objects.select_related("user", "department")
    # The serializer deliberately exposes the login user's ID.  Use that same
    # ID for detail routes so PATCH/DELETE operate on the account selected by
    # the client, even when User and AdminAccount primary keys differ.
    lookup_field = "user_id"

    def perform_create(self, serializer):
        account = serializer.save()
        log_activity(self.request.user, f"Created admin account for {account.user.get_full_name() or account.user.email}")

    def perform_update(self, serializer):
        account = serializer.save()
        log_activity(self.request.user, f"Updated admin account for {account.user.get_full_name() or account.user.email}")

    def get_permissions(self):
        if self.action in (
            "appoint_department_admin",
            "revoke_department_admin",
            "department_admin_candidates",
            "promote_member",
        ):
            return [IsApplicationAdmin(), PastorateAdminOnly()]
        return [SuperAdminOnly()]

    def _scoped_department(self, account, department_id):
        department = Department.objects.filter(pk=department_id).first()
        if not department:
            raise PermissionDenied("Department not found.")
        if account.role == AdminAccount.PASTORATE and not can_manage_department(account, department):
            raise PermissionDenied("You may only manage departments assigned to you.")
        return department

    @action(detail=False, methods=("get",))
    def department_admin_candidates(self, request):
        account = account_for(request.user)
        if account.role not in (AdminAccount.SUPER_ADMIN, AdminAccount.PASTORATE):
            return Response({"detail": "Only Super Admins and Pastorate Admins can appoint Department Admins."}, status=status.HTTP_403_FORBIDDEN)
        users = get_user_model().objects.filter(
            is_active=True,
            admin_account__isnull=True,
        ).order_by("first_name", "last_name", "email")
        return Response([
            {"id": user.id, "name": user.get_full_name() or user.email, "email": user.email}
            for user in users
        ])

    @action(detail=False, methods=("post",))
    def appoint_department_admin(self, request):
        account = account_for(request.user)
        department = self._scoped_department(account, request.data.get("department_id"))
        user_id = request.data.get("user_id")
        user = get_user_model().objects.filter(pk=user_id, is_active=True).first()
        if not user:
            return Response({"detail": "An active user account is required."}, status=status.HTTP_400_BAD_REQUEST)
        current_account = account_for(user)
        if current_account and current_account.role != AdminAccount.DEPARTMENT_ADMIN:
            return Response({"detail": "Only a regular user or current Department Admin can be appointed."}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            replaced_accounts = list(
                AdminAccount.objects.select_related("user").filter(
                    role=AdminAccount.DEPARTMENT_ADMIN,
                    department=department,
                ).exclude(pk=getattr(current_account, "pk", None))
            )
            for replaced in replaced_accounts:
                Member.objects.filter(user=replaced.user).update(user=None)
                replaced.user.is_active = False
                replaced.user.set_unusable_password()
                replaced.user.save(update_fields=("is_active", "password"))
                replaced.delete()
            if current_account:
                current_account.department = department
                current_account.save(update_fields=("department",))
                appointed = current_account
            else:
                appointed = AdminAccount.objects.create(user=user, role=AdminAccount.DEPARTMENT_ADMIN, department=department)
        for replaced in replaced_accounts:
            log_activity(request.user, f"Revoked Department Admin access for {replaced.user.get_full_name() or replaced.user.email} in {department.name}", department)
        log_activity(request.user, f"Appointed {user.get_full_name() or user.email} as Department Admin for {department.name}", department)
        return Response(AdminAccountSerializer(appointed).data)

    @action(detail=False, methods=("post",))
    def revoke_department_admin(self, request):
        account = account_for(request.user)
        department = self._scoped_department(account, request.data.get("department_id"))
        appointed = AdminAccount.objects.filter(role=AdminAccount.DEPARTMENT_ADMIN, department=department).select_related("user").first()
        if not appointed:
            return Response({"detail": "This department has no active Department Admin."}, status=status.HTTP_404_NOT_FOUND)
        name = appointed.user.get_full_name() or appointed.user.email
        appointed.delete()
        log_activity(request.user, f"Revoked Department Admin access for {name} in {department.name}", department)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def destroy(self, request, *args, **kwargs):
        account = self.get_object()
        if account.role == AdminAccount.SUPER_ADMIN: return Response({"detail": "The Super Admin account cannot be removed."}, status=status.HTTP_403_FORBIDDEN)
        user = account.user
        admin_name = user.get_full_name() or user.email

        with transaction.atomic():
            # A promoted member must be eligible to be promoted again after
            # their admin access is removed.
            Member.objects.filter(user=user).update(user=None)
            account.delete()

            # Keep the user row for protected audit records (announcements,
            # reports, approvals, etc.), but retire its credentials and free
            # the previous email/username for a future admin account.
            user.username = f"deleted-admin-{user.pk}"
            user.email = f"deleted-admin-{user.pk}@deleted.invalid"
            user.is_active = False
            user.set_unusable_password()
            user.save(update_fields=("username", "email", "is_active", "password"))

        log_activity(request.user, f"Removed admin access for {admin_name}")
        return Response(status=status.HTTP_204_NO_CONTENT)
    @action(detail=False, methods=("post",))
    def promote_member(self, request):
        if "roles" in request.data:
            return Response(
                {"roles": "An account may have only one primary administrative role."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        member_id = request.data.get("member_id")
        role = request.data.get("role")
        department_id = request.data.get("department_id")
        category = request.data.get("category")
        pastorate_id = request.data.get("pastorate_id")
        department_ids = request.data.get("department_ids") or []
        is_sunday_school_teacher = request.data.get(
            "is_sunday_school_teacher",
            request.data.get("isSundaySchoolTeacher", False),
        )
        temporary_password = secrets.token_urlsafe(18)
        
        if not member_id or not role:
            return Response({"detail": "member_id and role are required."}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(is_sunday_school_teacher, bool):
            return Response(
                {"detail": "is_sunday_school_teacher must be a boolean."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if role == AdminAccount.SUNDAY_SCHOOL_TEACHER:
            is_sunday_school_teacher = True
        elif is_sunday_school_teacher and role not in (
            AdminAccount.CATEGORY_ADMIN,
            AdminAccount.DEPARTMENT_ADMIN,
            AdminAccount.PASTORATE,
        ):
            return Response(
                {"detail": "Only Category, Departmental, or Pastorate Admins may also be Sunday School Teachers."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        
        try:
            member = Member.objects.get(pk=member_id)
        except Member.DoesNotExist:
            return Response({"detail": "Member not found."}, status=status.HTTP_404_NOT_FOUND)
        if not member.email.strip():
            return Response({"detail": "This member must have an email address before being promoted to an admin."}, status=status.HTTP_400_BAD_REQUEST)
        appointment_department = None
        account = account_for(request.user)
        if account.role not in (AdminAccount.SUPER_ADMIN, AdminAccount.PASTORATE):
            return Response({"detail": "Only Super Admins and Pastorate Admins can promote members to admin."}, status=status.HTTP_403_FORBIDDEN)
        if account.role == AdminAccount.PASTORATE:
            if role != AdminAccount.DEPARTMENT_ADMIN or not department_id:
                return Response({"detail": "Pastorate Admins can only appoint Department Admins."}, status=status.HTTP_403_FORBIDDEN)
            department = Department.objects.filter(pk=department_id).first()
            if not department or not can_manage_department(account, department):
                return Response({"detail": "You may only appoint Department Admins in your pastorate."}, status=status.HTTP_403_FORBIDDEN)
            if not member.departments.filter(pk=department.pk).exists():
                return Response({"detail": "The selected member must belong to the department."}, status=status.HTTP_400_BAD_REQUEST)
            appointment_department = department

        if member.user:
            try:
                member.user.admin_account
            except AdminAccount.DoesNotExist:
                orphaned_user = member.user
                orphaned_user.username = f"orphaned-member-{orphaned_user.pk}@deleted.invalid"
                orphaned_user.email = orphaned_user.username
                orphaned_user.is_active = False
                orphaned_user.set_unusable_password()
                orphaned_user.save(update_fields=("username", "email", "is_active", "password"))
                member.user = None
                member.save(update_fields=("user",))
            else:
                return Response({"detail": "This member already has an admin account."}, status=status.HTTP_400_BAD_REQUEST)
        
        User = get_user_model()
        username = member.email or f"{member.first_name.lower()}.{member.last_name.lower()}@member"
        password = temporary_password
        
        try:
            user = User.objects.create_user(
                username=username,
                email=member.email or username,
                first_name=member.first_name,
                last_name=member.last_name,
                password=password
            )
        except Exception as e:
            return Response({"detail": f"Failed to create user: {str(e)}"}, status=status.HTTP_400_BAD_REQUEST)
        
        admin_data = {
            "role": role,
            "has_sunday_school_teacher": is_sunday_school_teacher,
        }
        if role == AdminAccount.DEPARTMENT_ADMIN and department_id:
            try:
                admin_data["department"] = Department.objects.get(pk=department_id)
                appointment_department = admin_data["department"]
            except Department.DoesNotExist:
                user.delete()
                return Response({"detail": "Department not found."}, status=status.HTTP_400_BAD_REQUEST)
        elif role == AdminAccount.CATEGORY_ADMIN and category:
            admin_data["category"] = category
        elif role == AdminAccount.PASTORATE:
            pastorate = Pastorate.objects.filter(pk=pastorate_id).first()
            if not pastorate and not department_ids:
                member_pastorates = Pastorate.objects.filter(
                    departments__members=member,
                ).distinct()
                if member_pastorates.count() == 1:
                    pastorate = member_pastorates.first()
            if not pastorate and not department_ids:
                pastorate = Pastorate.objects.filter(name="General Pastorate").first()
                if not pastorate:
                    pastorate = Pastorate.objects.create(name="General Pastorate")
            if not pastorate:
                user.delete()
                return Response({"detail": "A valid pastorate is required."}, status=status.HTTP_400_BAD_REQUEST)
            departments = Department.objects.filter(pk__in=department_ids, pastorate=pastorate)
            if departments.count() != len(set(department_ids)):
                user.delete()
                return Response({"detail": "Select at least one valid department in the selected pastorate."}, status=status.HTTP_400_BAD_REQUEST)
            if department_ids and AdminAccount.objects.filter(
                role=AdminAccount.PASTORATE,
                departments__in=departments,
            ).exists():
                user.delete()
                return Response({"detail": "One or more selected departments are already assigned to another Pastorate Admin."}, status=status.HTTP_400_BAD_REQUEST)
            admin_data["pastorate"] = pastorate
        
        try:
            with transaction.atomic():
                replaced_name = None
                if account.role == AdminAccount.PASTORATE:
                    previous = AdminAccount.objects.select_related("user").filter(
                        role=AdminAccount.DEPARTMENT_ADMIN,
                        department_id=department_id,
                    ).first()
                    if previous and previous.user_id != user.id:
                        replaced_name = previous.user.get_full_name() or previous.user.email
                        Member.objects.filter(user=previous.user).update(user=None)
                        previous_user = previous.user
                        previous.delete()
                        previous_user.username = f"replaced-admin-{previous_user.pk}"
                        previous_user.email = f"replaced-admin-{previous_user.pk}@deleted.invalid"
                        previous_user.is_active = False
                        previous_user.set_unusable_password()
                        previous_user.save(update_fields=("username", "email", "is_active", "password"))

                admin_account = AdminAccount.objects.create(
                    user=user,
                    must_set_password=True,
                    profile_photo_url=member.photo_url,
                    **admin_data,
                )
                if role == AdminAccount.PASTORATE:
                    admin_account.departments.set(departments)
                member.user = user
                member.save(update_fields=("user",))
                send_admin_account_created_email(user, temporary_password)
            if replaced_name:
                log_activity(request.user, f"Revoked Department Admin access for {replaced_name} in {appointment_department.name}", appointment_department)
                log_activity(request.user, f"Replaced Department Admin for {appointment_department.name} with {member.first_name} {member.last_name}", appointment_department)
            else:
                log_activity(request.user, f"Appointed {member.first_name} {member.last_name} as Department Admin for {appointment_department.name}" if appointment_department else f"Promoted {member.first_name} {member.last_name} to {role}")
            log_activity(request.user, f"Created admin account for {member.first_name} {member.last_name}", appointment_department)
            return Response(AdminAccountSerializer(admin_account).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            user.delete()
            return Response({"detail": f"Failed to create admin account: {str(e)}"}, status=status.HTTP_400_BAD_REQUEST)
    
    @action(detail=False, methods=("post",))
    def demote_admin(self, request):
        admin_id = request.data.get("admin_id")
        
        if not admin_id:
            return Response({"detail": "admin_id is required."}, status=status.HTTP_400_BAD_REQUEST)
        
        try:
            admin_account = AdminAccount.objects.get(user_id=admin_id)
        except AdminAccount.DoesNotExist:
            return Response({"detail": "Admin account not found."}, status=status.HTTP_404_NOT_FOUND)
        
        if admin_account.role == AdminAccount.SUPER_ADMIN:
            return Response({"detail": "Cannot demote Super Admin."}, status=status.HTTP_403_FORBIDDEN)
        
        user = admin_account.user
        member = Member.objects.filter(user=user).first()
        
        if member:
            member.user = None
            member.save(update_fields=("user",))
        
        admin_name = f"{user.first_name} {user.last_name}"
        admin_account.delete()
        user.delete()
        
        log_activity(request.user, f"Demoted {admin_name} to regular member")
        return Response({"detail": "Admin successfully demoted to regular member."}, status=status.HTTP_200_OK)

class AnnouncementViewSet(viewsets.ModelViewSet):
    serializer_class = AnnouncementSerializer; permission_classes = (IsApplicationAdmin, NonCategoryAdmin, ReadOnlyManagingAdmin)
    def get_queryset(self):
        account = account_for(self.request.user); query = Announcement.objects.select_related("department", "author")
        if account.role in (AdminAccount.SUPER_ADMIN, AdminAccount.MANAGING_DEPARTMENTS):
            return query
        if account.role == AdminAccount.PASTORATE and self.action in ("list", "retrieve"):
            return query
        return query.filter(department__in=assigned_departments(account))
    def perform_create(self, serializer):
        account = account_for(self.request.user); department = serializer.validated_data.get("department")
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE):
            if not department or not can_manage_department(account, department): raise permissions.PermissionDenied("You may only post for an assigned department.")
            serializer.save(author=self.request.user, department=department)
        else: serializer.save(author=self.request.user)

class DepartmentReportViewSet(viewsets.ModelViewSet):
    serializer_class = DepartmentReportSerializer; permission_classes = (IsApplicationAdmin, NonCategoryAdmin, ReadOnlyManagingAdmin)
    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsApplicationAdmin()]
        return [IsApplicationAdmin(), NonCategoryAdmin(), ReadOnlyManagingAdmin()]
    def get_queryset(self):
        account = account_for(self.request.user); query = DepartmentReport.objects.select_related("department", "submitted_by")
        if account.role in (AdminAccount.SUPER_ADMIN, AdminAccount.MANAGING_DEPARTMENTS):
            return query
        if account.role == AdminAccount.PASTORATE and self.action in ("list", "retrieve"):
            return query
        if account.role == AdminAccount.CATEGORY_ADMIN:
            return query.filter(department__members__category=account.category).distinct()
            return query.filter(department__in=assigned_departments(account))
    def perform_create(self, serializer):
        account = account_for(self.request.user)
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE):
            department = serializer.validated_data.get("department")
            if not department or not can_manage_department(account, department): raise permissions.PermissionDenied("You may only submit reports for an assigned department.")
            serializer.save(submitted_by=self.request.user, department=department)
        else:
            if not serializer.validated_data.get("department"): raise permissions.PermissionDenied("A department is required.")
            serializer.save(submitted_by=self.request.user)

class AttendanceRecordViewSet(viewsets.ModelViewSet):
    serializer_class = AttendanceRecordSerializer; permission_classes = (IsApplicationAdmin, ReadOnlyManagingAdmin)
    def get_queryset(self):
        account = account_for(self.request.user); query = AttendanceRecord.objects.select_related("category", "recorded_by")
        if account.role in (AdminAccount.SUPER_ADMIN, AdminAccount.MANAGING_DEPARTMENTS):
            return query
        if account.role == AdminAccount.PASTORATE and self.action in ("list", "retrieve"):
            return query
        if account.role == AdminAccount.CATEGORY_ADMIN:
            return query.filter(category__name=account.category)
        return query.filter(department__in=assigned_departments(account))
    def perform_create(self, serializer):
        account = account_for(self.request.user)
        category_name = account.category if account.role == AdminAccount.CATEGORY_ADMIN else "General"
        category = Category.objects.get_or_create(name=category_name)[0]
        department = serializer.validated_data.get("department") or (assigned_departments(account).first() if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE) else None)
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE) and not can_manage_department(account, department): raise permissions.PermissionDenied("You may only record attendance for an assigned department.")
        record = serializer.save(recorded_by=self.request.user, category=category, department=department)
        log_activity(self.request.user, f"Recorded attendance for {record.date:%b %d}", department)


class AttendanceSessionViewSet(viewsets.ModelViewSet):
    serializer_class = AttendanceSessionSerializer
    permission_classes = (IsApplicationAdmin,)

    def get_permissions(self):
        write_actions = (
            "create",
            "update",
            "partial_update",
            "destroy",
            "record_entry",
            "add_guest",
            "submit",
            "reopen",
        )

        if self.action in write_actions:
            return [IsApplicationAdmin(), SuperAdminOnly()]

        return [IsApplicationAdmin()]

    def get_queryset(self):
        account = account_for(self.request.user)

        queryset = AttendanceSession.objects.select_related(
            "created_by",
            "submitted_by",
        )

        entries = AttendanceEntry.objects.select_related(
            "member",
            "recorded_by",
        )

        if account.role == AdminAccount.CATEGORY_ADMIN:
            entries = entries.filter(member__category=account.category)

            return queryset.prefetch_related(
                Prefetch("entries", queryset=entries),
                Prefetch("guests", queryset=AttendanceGuest.objects.none()),
                Prefetch("audit_logs", queryset=AttendanceAuditLog.objects.none()),
            )

        return queryset.prefetch_related(
            Prefetch("entries", queryset=entries),
            "guests",
            "audit_logs__performed_by",
        )

    def _ensure_session_editable(self, session):
        if not is_session_editable(session):
            raise PermissionDenied(
                "This attendance session is locked. The Super Admin must reopen it before editing."
            )

    def _save_attendance_snapshot(self, session):
        attendance = self.request.data.get("attendance")
        if attendance is not None:
            if not isinstance(attendance, dict):
                raise ValidationError({"attendance": "Attendance must be an object keyed by member ID."})

            normalized_entries = {}
            for member_id, entry_status in attendance.items():
                try:
                    member_id = int(member_id)
                except (TypeError, ValueError):
                    raise ValidationError({"attendance": "Member IDs must be valid integers."})

                if entry_status not in (
                    AttendanceEntry.PRESENT,
                    AttendanceEntry.ABSENT,
                    "not-recorded",
                    "not_recorded",
                ):
                    raise ValidationError({"attendance": "Attendance status is invalid."})

                if not Member.objects.filter(pk=member_id).exists():
                    raise ValidationError({"attendance": f"Member {member_id} was not found."})

                if entry_status in (AttendanceEntry.PRESENT, AttendanceEntry.ABSENT):
                    normalized_entries[member_id] = entry_status

            AttendanceEntry.objects.filter(session=session).exclude(
                member_id__in=normalized_entries
            ).delete()

            for member_id, entry_status in normalized_entries.items():
                AttendanceEntry.objects.update_or_create(
                    session=session,
                    member_id=member_id,
                    defaults={
                        "status": entry_status,
                        "recorded_by": self.request.user,
                    },
                )

        if "unregisteredAttendees" in self.request.data:
            guests = self.request.data["unregisteredAttendees"]
            if not isinstance(guests, list):
                raise ValidationError({
                    "unregisteredAttendees": "Guests must be provided as a list."
                })

            current_guests = {
                str(guest.id): guest
                for guest in AttendanceGuest.objects.filter(session=session)
            }
            retained_guest_ids = set()

            for guest_data in guests:
                if not isinstance(guest_data, dict):
                    raise ValidationError({
                        "unregisteredAttendees": "Each guest must be an object."
                    })

                full_name = str(guest_data.get("name", "")).strip()
                if not full_name:
                    raise ValidationError({
                        "unregisteredAttendees": "Guest names cannot be empty."
                    })

                guest_id = guest_data.get("id")
                guest = current_guests.get(str(guest_id)) if guest_id else None
                if guest_id and not guest and str(guest_id).isdigit():
                    raise ValidationError({
                        "unregisteredAttendees": "A guest does not belong to this session."
                    })

                if guest:
                    guest.full_name = full_name
                    guest.notes = guest_data.get("notes", "")
                    guest.recorded_by = self.request.user
                    guest.save(update_fields=("full_name", "notes", "recorded_by"))
                    retained_guest_ids.add(guest.id)
                else:
                    guest = AttendanceGuest.objects.create(
                        session=session,
                        full_name=full_name,
                        notes=guest_data.get("notes", ""),
                        recorded_by=self.request.user,
                    )
                    retained_guest_ids.add(guest.id)

            AttendanceGuest.objects.filter(session=session).exclude(
                pk__in=retained_guest_ids
            ).delete()

    @transaction.atomic
    def perform_create(self, serializer):
        session = serializer.save(created_by=self.request.user)
        self._save_attendance_snapshot(session)

        AttendanceAuditLog.objects.create(
            session=session,
            performed_by=self.request.user,
            action=AttendanceAuditLog.CREATED,
        )

    @transaction.atomic
    def perform_update(self, serializer):
        session = self.get_object()
        self._ensure_session_editable(session)

        old_values = {
            "date": str(session.date),
            "service_type": session.service_type,
            "stage": session.stage,
            "title": session.title,
            "notes": session.notes,
        }

        session = serializer.save()
        self._save_attendance_snapshot(session)

        AttendanceAuditLog.objects.create(
            session=session,
            performed_by=self.request.user,
            action=AttendanceAuditLog.CORRECTED,
            details={
                "type": "session_updated",
                "previous_values": old_values,
                "new_values": {
                    "date": str(session.date),
                    "service_type": session.service_type,
                    "stage": session.stage,
                    "title": session.title,
                    "notes": session.notes,
                },
            },
        )

    def perform_destroy(self, instance):
        self._ensure_session_editable(instance)

        instance.delete()


    @action(detail=True, methods=("get",), url_path="members")
    def members(self, request, pk=None):
        session = self.get_object()
        account = account_for(request.user)

        members = Member.objects.all().order_by("last_name", "first_name")

        if account.role == AdminAccount.CATEGORY_ADMIN:
            members = members.filter(category=account.category)

        search = request.query_params.get("search", "").strip()

        if search:
            members = members.filter(
                Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
            )

        entries = {
            entry.member_id: entry.status
            for entry in AttendanceEntry.objects.filter(
                session=session,
                member__in=members,
            )
        }

        member_data = AttendanceMemberSerializer(
            members,
            many=True,
        ).data

        results = []

        for member in member_data:
            member_id = member["id"]
            attendance_status = entries.get(member_id, "not_recorded")

            results.append({
                **member,
                "attendance_status": attendance_status,
            })

        present_count = sum(
            1 for member in results
            if member["attendance_status"] == AttendanceEntry.PRESENT
        )

        absent_count = sum(
            1 for member in results
            if member["attendance_status"] == AttendanceEntry.ABSENT
        )

        return Response({
            "total_members": len(results),
            "present": present_count,
            "absent": absent_count,
            "not_recorded": len(results) - present_count - absent_count,
            "members": results,
        })


    @action(detail=True, methods=("post",), url_path="entries")
    def record_entry(self, request, pk=None):
        session = self.get_object()
        self._ensure_session_editable(session)

        member_id = request.data.get("member_id")
        entry_status = request.data.get("status")

        if not member_id or entry_status not in (
            AttendanceEntry.PRESENT,
            AttendanceEntry.ABSENT,
            "not_recorded",
        ):
            return Response(
                {"detail": "Provide a valid member_id and status."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        member = Member.objects.filter(pk=member_id).first()

        if not member:
            return Response(
                {"detail": "Member not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if entry_status == "not_recorded":
            deleted_count, _ = AttendanceEntry.objects.filter(
                session=session,
                member=member,
            ).delete()

            if deleted_count:
                AttendanceAuditLog.objects.create(
                    session=session,
                    performed_by=request.user,
                    action=AttendanceAuditLog.CORRECTED,
                    details={
                        "type": "attendance_cleared",
                        "member_id": member.id,
                        "member_name": str(member),
                    },
                )

            return Response(
                {"detail": "Attendance entry cleared."},
                status=status.HTTP_200_OK,
            )

        entry, created = AttendanceEntry.objects.update_or_create(
            session=session,
            member=member,
            defaults={
                "status": entry_status,
                "recorded_by": request.user,
            },
        )

        AttendanceAuditLog.objects.create(
            session=session,
            performed_by=request.user,
            action=AttendanceAuditLog.CORRECTED,
            details={
                "type": "attendance_recorded" if created else "attendance_updated",
                "member_id": member.id,
                "member_name": str(member),
                "status": entry_status,
            },
        )

        return Response(
            AttendanceEntrySerializer(entry).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @action(detail=True, methods=("post",), url_path="guests")
    def add_guest(self, request, pk=None):
        session = self.get_object()
        self._ensure_session_editable(session)

        full_name = str(request.data.get("full_name", "")).strip()
        notes = str(request.data.get("notes", "")).strip()

        if not full_name:
            return Response(
                {"full_name": "Guest name is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        guest = AttendanceGuest.objects.create(
            session=session,
            full_name=full_name,
            notes=notes,
            recorded_by=request.user,
        )

        AttendanceAuditLog.objects.create(
            session=session,
            performed_by=request.user,
            action=AttendanceAuditLog.CORRECTED,
            details={
                "type": "guest_added",
                "guest_id": guest.id,
                "guest_name": guest.full_name,
            },
        )

        return Response(
            AttendanceGuestSerializer(guest).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=("post",))
    def submit(self, request, pk=None):
        session = self.get_object()
        self._ensure_session_editable(session)

        if session.status == AttendanceSession.SUBMITTED:
            return Response(
                {"detail": "This session has already been submitted."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        session.status = AttendanceSession.SUBMITTED
        session.reopened_until = None
        session.submitted_by = request.user
        session.submitted_at = timezone.now()
        session.save(update_fields=(
            "status",
            "reopened_until",
            "submitted_by",
            "submitted_at",
            "updated_at",
        ))

        AttendanceAuditLog.objects.create(
            session=session,
            performed_by=request.user,
            action=AttendanceAuditLog.SUBMITTED,
        )

        return Response(self.get_serializer(session).data)

    @action(detail=True, methods=("post",))
    def reopen(self, request, pk=None):
        session = self.get_object()
        current_status = effective_session_status(session)

        if current_status not in (
            AttendanceSession.SUBMITTED,
            "locked",
        ):
            return Response(
                {"detail": "Only submitted or locked sessions can be reopened."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        duration_hours, expires_at = reopen_expiry(
            request.data.get(
                "duration_hours",
                DEFAULT_REOPEN_DURATION_HOURS,
            )
        )
        session.status = AttendanceSession.REOPENED
        session.reopened_until = expires_at
        session.save(update_fields=("status", "reopened_until", "updated_at"))

        AttendanceAuditLog.objects.create(
            session=session,
            performed_by=request.user,
            action=AttendanceAuditLog.REOPENED,
            details={
                "duration_hours": duration_hours,
                "reopened_until": expires_at.isoformat(),
            },
        )

        return Response(self.get_serializer(session).data)


def _follow_up_members(account):
    members = Member.objects.all()
    if account.role == AdminAccount.CATEGORY_ADMIN:
        return members.filter(category=account.category)
    return members


def _attendance_follow_up_data(account, now=None):
    current_time = now or timezone.now()
    today = lagos_now(current_time).date()
    days_since_sunday = (today.weekday() + 1) % 7 or 7
    latest_sunday = today - timedelta(days=days_since_sunday)
    members = list(_follow_up_members(account))
    member_by_id = {member.id: member for member in members}

    if not members:
        return {
            "threshold": 3,
            "as_of": latest_sunday.isoformat(),
            "summary": {
                "needs_contact": 0,
                "contacted": 0,
                "returned": 0,
            },
            "cases": [],
            "recent_contacts": [],
        }

    scoped_entries = AttendanceEntry.objects.filter(
        member_id__in=member_by_id,
    ).only("session_id", "member_id", "status")
    sessions = AttendanceSession.objects.filter(
        service_type=AttendanceSession.SUNDAY,
        date__lte=latest_sunday,
    ).order_by("date").prefetch_related(
        Prefetch("entries", queryset=scoped_entries),
    )

    sessions_by_date = {}
    for session in sessions:
        sessions_by_date.setdefault(session.date, []).append(session)

    daily_attendance = {}
    present_dates_by_member = {}
    for session_date, date_sessions in sessions_by_date.items():
        if any(
            session.status != AttendanceSession.SUBMITTED
            and not (
                session.status == AttendanceSession.REOPENED
                and effective_session_status(session, current_time) == "locked"
            )
            for session in date_sessions
        ):
            daily_attendance[session_date] = None
            continue

        present_ids = set()
        absent_ids = set()
        for session in date_sessions:
            for entry in session.entries.all():
                if entry.status == AttendanceEntry.PRESENT:
                    present_ids.add(entry.member_id)
                    previous_present = present_dates_by_member.get(
                        entry.member_id,
                    )
                    if (
                        previous_present is None
                        or session_date > previous_present
                    ):
                        present_dates_by_member[entry.member_id] = session_date
                elif entry.status == AttendanceEntry.ABSENT:
                    absent_ids.add(entry.member_id)
        daily_attendance[session_date] = (present_ids, absent_ids)

    def status_for(member_id, session_date):
        daily_status = daily_attendance.get(session_date)
        if not daily_status:
            return None
        present_ids, absent_ids = daily_status
        if member_id in present_ids:
            return AttendanceEntry.PRESENT
        if member_id in absent_ids:
            return AttendanceEntry.ABSENT
        return None

    required_sundays = [
        latest_sunday - timedelta(days=7 * offset)
        for offset in range(3)
    ]
    qualifying_members = [
        member
        for member in members
        if all(
            status_for(member.id, session_date) == AttendanceEntry.ABSENT
            for session_date in required_sundays
        )
    ]

    qualifying_ids = [member.id for member in qualifying_members]
    recent_cutoff = current_time - timedelta(days=30)
    follow_ups = list(
        AttendanceFollowUp.objects.filter(
            member_id__in=member_by_id,
        )
        .filter(
            Q(member_id__in=qualifying_ids)
            | Q(contacted_at__gte=recent_cutoff)
        )
        .select_related("contacted_by", "member")
    )
    follow_up_by_case = {
        (follow_up.member_id, follow_up.trigger_date): follow_up
        for follow_up in follow_ups
    }

    cases = []
    for member in qualifying_members:
        streak_dates = []
        session_date = latest_sunday
        earliest_date = min(sessions_by_date, default=latest_sunday)
        while session_date >= earliest_date:
            if status_for(member.id, session_date) != AttendanceEntry.ABSENT:
                break
            streak_dates.append(session_date)
            session_date -= timedelta(days=7)

        trigger_date = streak_dates[-3]
        follow_up = follow_up_by_case.get((member.id, trigger_date))
        last_attended_date = present_dates_by_member.get(member.id)
        cases.append(
            {
                "member": {
                    "id": member.id,
                    "first_name": member.first_name,
                    "last_name": member.last_name,
                    "category": member.category,
                },
                "trigger_date": trigger_date.isoformat(),
                "last_absent_date": latest_sunday.isoformat(),
                "consecutive_absences": len(streak_dates),
                "last_attended_date": (
                    last_attended_date.isoformat()
                    if last_attended_date
                    else None
                ),
                "status": "contacted" if follow_up else "needs_contact",
                "follow_up": (
                    {
                        "contacted_at": follow_up.contacted_at.isoformat(),
                        "contacted_by": (
                            follow_up.contacted_by.get_full_name().strip()
                            or follow_up.contacted_by.get_username()
                            if follow_up.contacted_by
                            else "Former admin"
                        ),
                        "note": follow_up.note,
                        "next_follow_up_date": (
                            follow_up.next_follow_up_date.isoformat()
                            if follow_up.next_follow_up_date
                            else None
                        ),
                    }
                    if follow_up
                    else None
                ),
            }
        )

    recent_contacts = [
        {
            "member": {
                "id": follow_up.member_id,
                "first_name": follow_up.member.first_name,
                "last_name": follow_up.member.last_name,
                "category": follow_up.member.category,
            },
            "trigger_date": follow_up.trigger_date.isoformat(),
            "contacted_at": follow_up.contacted_at.isoformat(),
            "contacted_by": (
                follow_up.contacted_by.get_full_name().strip()
                or follow_up.contacted_by.get_username()
                if follow_up.contacted_by
                else "Former admin"
            ),
            "note": follow_up.note,
            "returned": (
                present_dates_by_member.get(follow_up.member_id)
                is not None
                and present_dates_by_member[follow_up.member_id]
                > lagos_now(follow_up.contacted_at).date()
            ),
        }
        for follow_up in follow_ups
        if follow_up.contacted_at >= recent_cutoff
    ][:20]

    return {
        "threshold": 3,
        "as_of": latest_sunday.isoformat(),
        "summary": {
            "needs_contact": sum(
                case["status"] == "needs_contact" for case in cases
            ),
            "contacted": sum(
                case["status"] == "contacted" for case in cases
            ),
            "returned": sum(contact["returned"] for contact in recent_contacts),
        },
        "cases": cases,
        "recent_contacts": recent_contacts,
    }


class AttendanceFollowUpsView(APIView):
    permission_classes = (IsApplicationAdmin,)
    allowed_roles = (
        AdminAccount.SUPER_ADMIN,
        AdminAccount.CATEGORY_ADMIN,
        AdminAccount.PASTORATE,
    )

    def _account(self, request):
        account = account_for(request.user)
        if not account or account.role not in self.allowed_roles:
            raise PermissionDenied(
                "You do not have permission to view attendance follow-ups."
            )
        return account

    def get(self, request):
        account = self._account(request)
        return Response(_attendance_follow_up_data(account))

    def post(self, request):
        account = self._account(request)
        try:
            member_id = int(request.data.get("member_id"))
        except (TypeError, ValueError):
            raise ValidationError({"member_id": "Provide a valid member ID."})

        trigger_date_value = request.data.get("trigger_date", "")
        try:
            trigger_date = parse_date(str(trigger_date_value))
        except ValueError:
            trigger_date = None
        if not trigger_date:
            raise ValidationError(
                {"trigger_date": "Provide a valid trigger date."}
            )

        note = request.data.get("note", "")
        if not isinstance(note, str):
            raise ValidationError({"note": "The follow-up note must be text."})

        next_date_value = request.data.get("next_follow_up_date") or ""
        try:
            next_follow_up_date = (
                parse_date(str(next_date_value)) if next_date_value else None
            )
        except ValueError:
            next_follow_up_date = None
        if next_date_value and not next_follow_up_date:
            raise ValidationError(
                {"next_follow_up_date": "Provide a valid date."}
            )

        member = _follow_up_members(account).filter(pk=member_id).first()
        if not member:
            raise PermissionDenied(
                "You do not have access to this member's follow-up."
            )

        active_case = next(
            (
                case
                for case in _attendance_follow_up_data(account)["cases"]
                if case["member"]["id"] == member.id
                and case["trigger_date"] == trigger_date.isoformat()
            ),
            None,
        )
        if not active_case:
            return Response(
                {
                    "detail": (
                        "This member no longer meets the follow-up criteria. "
                        "Refresh the page and try again."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        follow_up, _ = AttendanceFollowUp.objects.update_or_create(
            member=member,
            trigger_date=trigger_date,
            defaults={
                "contacted_by": request.user,
                "contacted_at": timezone.now(),
                "note": note.strip(),
                "next_follow_up_date": next_follow_up_date,
            },
        )
        return Response(
            {
                "contacted_at": follow_up.contacted_at.isoformat(),
                "detail": "Follow-up saved.",
            },
            status=status.HTTP_200_OK,
        )


class ChurchEventViewSet(viewsets.ModelViewSet):
    serializer_class = ChurchEventSerializer; permission_classes = (IsApplicationAdmin, NonCategoryAdmin, ReadOnlyManagingAdmin)
    def get_queryset(self):
        account = account_for(self.request.user); query = ChurchEvent.objects.select_related("department", "created_by")
        if account.role in (AdminAccount.SUPER_ADMIN, AdminAccount.MANAGING_DEPARTMENTS):
            return query
        if account.role == AdminAccount.PASTORATE and self.action in ("list", "retrieve"):
            return query
        return query.filter(department__in=assigned_departments(account))
    def perform_create(self, serializer):
        account = account_for(self.request.user); department = serializer.validated_data.get("department")
        if account.role in (AdminAccount.DEPARTMENT_ADMIN, AdminAccount.PASTORATE):
            if not department or not can_manage_department(account, department): raise permissions.PermissionDenied("You may only create events for an assigned department.")
        event = serializer.save(created_by=self.request.user, department=department)
        log_activity(self.request.user, f"Created event: {event.name}", department)
    def perform_update(self, serializer):
        event = serializer.save(); log_activity(self.request.user, f"Updated event: {event.name}", event.department)
    def perform_destroy(self, instance):
        name, department = instance.name, instance.department; instance.delete(); log_activity(self.request.user, f"Deleted event: {name}", department)

class ApprovalRequestViewSet(viewsets.ModelViewSet):
    serializer_class = ApprovalRequestSerializer; permission_classes = (IsApplicationAdmin,)
    def get_permissions(self):
        if self.action in ("update", "partial_update", "destroy"):
            return [IsApplicationAdmin()]
        return [IsApplicationAdmin(), ReadOnlyManagingAdmin()]
    def get_queryset(self):
        account = account_for(self.request.user); query = ApprovalRequest.objects.select_related("member", "requested_by", "requested_by__admin_account", "requested_by__admin_account__department")
        if account.role == AdminAccount.SUPER_ADMIN:
            return query
        if account.role == AdminAccount.PASTORATE:
            return query.filter(
                Q(pastorate_id=account.pastorate_id)
                | Q(member__departments__pastorate_id=account.pastorate_id)
            ).distinct()
        return query.filter(requested_by=self.request.user)
    def perform_create(self, serializer):
        account = account_for(self.request.user); member = serializer.validated_data["member"]
        if account.role == AdminAccount.PASTORATE:
            raise PermissionDenied("Pastorate Admins review membership requests; they do not submit them.")
        if account.role == AdminAccount.CATEGORY_ADMIN and member.category != account.category:
            raise PermissionDenied("You may only request changes for members in your category.")
        department_action = serializer.validated_data.get("changes", {}).get("departmentAction")
        if account.role == AdminAccount.DEPARTMENT_ADMIN:
            if department_action:
                department = Department.objects.filter(name=department_action.get("department")).first()
                if not department or department.pk != account.department_id:
                    raise PermissionDenied("You may only request membership changes for your department.")
                if department_action.get("action") == "remove" and not member.departments.filter(pk=department.pk).exists():
                    raise PermissionDenied("The member is not assigned to your department.")
            elif not member.departments.filter(pk=account.department_id).exists():
                raise PermissionDenied("You may only request changes for members in your department.")
        request = serializer.save(
            requested_by=self.request.user,
            pastorate=member.departments.filter(pk=account.department_id).values_list("pastorate", flat=True).first()
            if account.role == AdminAccount.DEPARTMENT_ADMIN else None,
        )
        log_activity(self.request.user, f"Submitted {request.type} request for {member}", account.department)
    def partial_update(self, request, *args, **kwargs):
        account = account_for(request.user)
        if account.role not in (AdminAccount.SUPER_ADMIN, AdminAccount.PASTORATE):
            return Response({"detail": "Only Super Admins and Pastorate Admins can review requests."}, status=status.HTTP_403_FORBIDDEN)
        approval = self.get_object(); decision = request.data.get("status")
        if approval.status != ApprovalRequest.PENDING or decision not in (ApprovalRequest.APPROVED, ApprovalRequest.REJECTED):
            return Response({"detail": "Only pending requests can be approved or rejected."}, status=status.HTTP_400_BAD_REQUEST)
        if approval.requested_by_id == request.user.id:
            return Response({"detail": "You cannot approve your own request."}, status=status.HTTP_403_FORBIDDEN)
        department_action = approval.changes.get("departmentAction") if approval.changes else None
        if account.role == AdminAccount.PASTORATE:
            target_department = Department.objects.filter(name=department_action.get("department")).first() if department_action else None
            in_scope = approval.pastorate_id == account.pastorate_id or approval.member.departments.filter(pastorate_id=account.pastorate_id).exists()
            if target_department:
                in_scope = target_department.pastorate_id == account.pastorate_id
            if not in_scope:
                return Response({"detail": "This request is outside your pastorate."}, status=status.HTTP_403_FORBIDDEN)
        rejection_reason = str(request.data.get("rejectionReason", "")).strip()
        if decision == ApprovalRequest.REJECTED and not rejection_reason:
            return Response({"rejectionReason": "A reason is required when rejecting a request."}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            if decision == ApprovalRequest.APPROVED:
                department_action = approval.changes.get("departmentAction") if approval.changes else None
                if department_action:
                    department = Department.objects.filter(name=department_action.get("department")).first()
                    if not department or (department.pastorate_id != account.pastorate_id and account.role != AdminAccount.SUPER_ADMIN):
                        return Response({"detail": "This department is outside your pastorate."}, status=status.HTTP_403_FORBIDDEN)
                    if department_action.get("action") == "add":
                        approval.member.departments.add(department)
                    elif department_action.get("action") == "remove":
                        approval.member.departments.remove(department)
                    log_activity(request.user, f"Approved membership request for {approval.member}", department)
                elif approval.type == ApprovalRequest.EDIT:
                    member_serializer = MemberSerializer(approval.member, data=approval.changes, partial=True)
                    member_serializer.is_valid(raise_exception=True)
                    member_serializer.save()
                else:
                    member = approval.member
                    member_name = str(member)
                    member.delete()
                    approval.member = None
                    log_activity(request.user, f"Approved deletion request for {member_name}")
            approval.status, approval.reviewed_by, approval.reviewed_at = decision, request.user, timezone.now()
            if decision == ApprovalRequest.REJECTED:
                approval.rejection_reason = rejection_reason
            approval.save(update_fields=("status", "reviewed_by", "reviewed_at", "rejection_reason"))
            notify(
                approval.requested_by,
                f"Request {decision}",
                f"Your request for {approval.member or 'a member'} was {decision} by {request.user.get_full_name() or request.user.email}."
                + (f" Reason: {rejection_reason}" if rejection_reason else ""),
            )
        return Response(ApprovalRequestSerializer(approval).data)

    def update(self, request, *args, **kwargs):
        return Response(
            {"detail": "Approval requests cannot be edited after submission. Review them with PATCH."},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = (IsApplicationAdmin,)

    def get_queryset(self):
        return Notification.objects.filter(recipient=self.request.user)

    @action(detail=True, methods=("post",))
    def mark_read(self, request, pk=None):
        notification = self.get_object()
        if notification.read_at is None:
            notification.read_at = timezone.now()
            notification.save(update_fields=("read_at",))
        return Response(NotificationSerializer(notification).data)

@api_view(("POST",))
@permission_classes((permissions.AllowAny,))
def login(request):
    email = str(request.data.get("email", "")).strip().lower()
    password = request.data.get("password", "")
    if not email or not password:
        return Response({"detail": "Email and password are required."}, status=status.HTTP_400_BAD_REQUEST)
    user = authenticate(request, username=email, password=password)
    if not user or not account_for(user): return Response({"detail": "Invalid credentials or inactive admin account."}, status=status.HTTP_401_UNAUTHORIZED)
    user.last_login = timezone.now()
    user.save(update_fields=("last_login",))
    token, _ = Token.objects.get_or_create(user=user)
    log_activity(user, "Admin logged in")
    return Response({"token": token.key, "user": AdminAccountSerializer(account_for(user)).data})


PASSWORD_RESET_BREVO_TEMPLATE_ID = 3


@api_view(("POST",))
@permission_classes((permissions.AllowAny,))
def request_password_reset(request):
    email = str(request.data.get("email", "")).strip().lower()
    user = get_user_model().objects.filter(email__iexact=email, is_active=True, admin_account__isnull=False).first()
    if not user:
        return Response({"detail": "No active admin account exists for that email."}, status=status.HTTP_404_NOT_FOUND)
    raw_token = secrets.token_urlsafe(48)
    reset = PasswordResetToken.objects.create(
        user=user,
        token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
        expires_at=timezone.now() + timedelta(minutes=30),
    )
    reset_url = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password/{raw_token}"
    try:
        first_name = user.first_name.strip() or "there"
        message = BrevoTemplateEmailMessage(
            subject="Reset your FGC Olugoke password",
            body=(
                f"Hello {first_name},\n\n"
                "Use the link below to reset your password. "
                "This link expires in 30 minutes.\n\n"
                f"{reset_url}\n"
            ),
            from_email=settings.DEFAULT_FROM_EMAIL,
            to=[user.email],
            template_id=PASSWORD_RESET_BREVO_TEMPLATE_ID,
            template_params={
                "FIRSTNAME": first_name,
                "RESET_URL": reset_url,
            },
        )
        message.send(fail_silently=False)
    except Exception:
        # Keep any previously sent reset link usable when the provider rejects
        # this delivery attempt, and retain the technical reason in server logs.
        reset.delete()
        logger.exception("Unable to send password-reset email")
        return Response({"detail": "We could not send the password-reset email. Please check the mail configuration and try again."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    PasswordResetToken.objects.filter(user=user, used_at__isnull=True).exclude(pk=reset.pk).update(used_at=timezone.now())
    return Response({"detail": "A password reset link has been sent to your email."})

@api_view(("POST",))
@permission_classes((permissions.AllowAny,))
def confirm_password_reset(request, token):
    password = request.data.get("password", "")
    confirmation = request.data.get("confirmPassword", "")
    if password != confirmation:
        return Response({"detail": "Passwords do not match."}, status=status.HTTP_400_BAD_REQUEST)
    reset = PasswordResetToken.objects.select_related("user").filter(token_hash=hashlib.sha256(token.encode()).hexdigest(), used_at__isnull=True, expires_at__gt=timezone.now()).first()
    if not reset:
        return Response({"detail": "This password reset link is invalid or expired."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        validate_password(password, reset.user)
    except Exception as error:
        return Response({"detail": error.messages}, status=status.HTTP_400_BAD_REQUEST)
    reset.user.set_password(password)
    reset.user.save(update_fields=("password",))
    log_activity(reset.user, "Admin password changed")
    Token.objects.filter(user=reset.user).delete()
    reset.used_at = timezone.now()
    reset.save(update_fields=("used_at",))
    return Response({"detail": "Password reset successfully. Please sign in again."})

@api_view(("POST",))
@permission_classes((permissions.AllowAny,))
def logout(request):
    # Logout is intentionally idempotent: a locally stored token may already
    # have expired or been revoked, but the user should still be able to leave
    # the application without receiving a 401 response.
    if request.user.is_authenticated:
        log_activity(request.user, "Admin logged out")
        Token.objects.filter(user=request.user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)

@api_view(("GET",))
@permission_classes((IsAuthenticatedAdminAccount,))
def me(request): return Response(AdminAccountSerializer(account_for(request.user)).data)

@api_view(("POST",))
@permission_classes((IsAuthenticatedAdminAccount,))
def set_password(request):
    password = request.data.get("password", "")
    confirmation = request.data.get("confirmPassword", "")
    if password != confirmation:
        return Response({"detail": "Passwords do not match."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        validate_password(password, request.user)
    except Exception as error:
        return Response({"detail": error.messages}, status=status.HTTP_400_BAD_REQUEST)
    account = account_for(request.user)
    if not account.must_set_password:
        return Response({"detail": "Password setup is not required."}, status=status.HTTP_400_BAD_REQUEST)
    request.user.set_password(password)
    request.user.save(update_fields=("password",))
    log_activity(request.user, "Admin password changed")
    account.must_set_password = False
    account.save(update_fields=("must_set_password",))
    return Response({"detail": "Password set successfully."})

@api_view(("POST",))
@permission_classes((IsAuthenticatedAdminAccount,))
def change_password(request):
    current_password = request.data.get("currentPassword", "")
    password = request.data.get("password", "")
    confirmation = request.data.get("confirmPassword", "")
    if not current_password or not password or not confirmation:
        return Response({"detail": "All password fields are required."}, status=status.HTTP_400_BAD_REQUEST)
    if not request.user.check_password(current_password):
        return Response({"detail": "The current password is incorrect."}, status=status.HTTP_400_BAD_REQUEST)
    if request.user.check_password(password):
        return Response({"detail": "Your new password must be different from your current password."}, status=status.HTTP_400_BAD_REQUEST)
    if password != confirmation:
        return Response({"detail": "Passwords do not match."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        validate_password(password, request.user)
    except Exception as error:
        return Response({"detail": error.messages}, status=status.HTTP_400_BAD_REQUEST)
    request.user.set_password(password)
    request.user.save(update_fields=("password",))
    Token.objects.filter(user=request.user).delete()
    log_activity(request.user, "Admin password changed")
    return Response({"detail": "Password changed successfully."})

@api_view(("PATCH",))
@permission_classes((IsAuthenticatedAdminAccount,))
def change_profile_photo(request):
    account = account_for(request.user)
    account.profile_photo_url = request.data.get("photoUrl", "")
    account.save(update_fields=("profile_photo_url",))
    log_activity(request.user, "Admin profile picture changed")
    return Response(AdminAccountSerializer(account).data)

@api_view(("POST",))
@permission_classes((IsAuthenticatedAdminAccount,))
def upload_profile_photo(request):
    uploaded_file = request.FILES.get("file")
    photo_type = request.data.get("type")

    if not uploaded_file:
        return Response(
            {"detail": "No image file was provided."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if photo_type not in ("member", "admin"):
        return Response(
            {"detail": "Invalid photo type."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if uploaded_file.size > 3 * 1024 * 1024:
        return Response(
            {"detail": "Image must not exceed 3 MB."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    allowed_formats = {
        "JPEG": ("jpg", "image/jpeg"),
        "PNG": ("png", "image/png"),
        "WEBP": ("webp", "image/webp"),
    }

    try:
        image = Image.open(uploaded_file)
        image_format = image.format
        image.verify()

        if image_format not in allowed_formats:
            raise ValueError("Unsupported image format.")

    except (UnidentifiedImageError, OSError, ValueError):
        return Response(
            {"detail": "Please upload a valid JPEG, PNG, or WebP image."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    extension, content_type = allowed_formats[image_format]

    uploaded_file.seek(0)
    file_bytes = uploaded_file.read()

    filename = f"{uuid.uuid4().hex}.{extension}"
    storage_path = f"{photo_type}s/{filename}"

    if not settings.SUPABASE_URL or not settings.SUPABASE_SERVICE_ROLE_KEY:
        logger.error("Supabase Storage credentials are not configured.")
        return Response(
            {"detail": "Photo storage is not configured."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if not settings.SUPABASE_BUCKET_NAME:
        logger.error("Supabase Storage bucket name is not configured.")
        return Response(
            {"detail": "Photo storage bucket is not configured."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    try:
        client = create_client(
            settings.SUPABASE_URL,
            settings.SUPABASE_SERVICE_ROLE_KEY,
        )

        bucket = client.storage.from_(settings.SUPABASE_BUCKET_NAME)

        bucket.upload(
            storage_path,
            file_bytes,
            {
                "content-type": content_type,
                "cache-control": "3600",
                "upsert": "false",
            },
        )

        photo_url = bucket.get_public_url(storage_path)

        return Response(
            {"photoUrl": photo_url},
            status=status.HTTP_201_CREATED,
        )

    except Exception:
        logger.exception("Supabase profile photo upload failed.")
        return Response(
            {"detail": "Unable to upload photo. Please try again."},
            status=status.HTTP_502_BAD_GATEWAY,
        )

@api_view(("GET",))
@permission_classes((IsAuthenticatedAdminAccount,))
def membership_growth(request):
    """Cumulative registrations by month for the dashboard trend chart."""
    account = account_for(request.user)
    if account.role == AdminAccount.SUPER_ADMIN:
        members = Member.objects.all()
    elif account.role == AdminAccount.CATEGORY_ADMIN:
        members = Member.objects.filter(category=account.category)
    elif account.role in (AdminAccount.MANAGING_DEPARTMENTS, AdminAccount.PASTORATE):
        members = Member.objects.all()
    else:
        members = Member.objects.filter(departments__in=assigned_departments(account)).distinct()
    today = date.today(); months = []
    for offset in range(7, -1, -1):
        month_number = today.month - offset; year = today.year
        while month_number <= 0: month_number += 12; year -= 1
        months.append((year, month_number))
    result = []
    for year, month in months:
        end = date(year + (month == 12), 1 if month == 12 else month + 1, 1)
        result.append({"month": date(year, month, 1).strftime("%b"), "total": members.filter(date_joined__lt=end).count()})
    return Response(result)

@api_view(("GET",))
@permission_classes((IsAuthenticatedAdminAccount,))
def activity_log(request):
    if not is_super_admin(request.user):
        return Response({"detail": "Only the Super Admin can view activity logs."}, status=status.HTTP_403_FORBIDDEN)
    query = ActivityLog.objects.select_related("admin", "department")
    return Response(ActivityLogSerializer(query[:200], many=True).data)

@api_view(("GET",))
@permission_classes((permissions.AllowAny,))
def health(request):
    """Health check endpoint for Vercel monitoring."""
    from django.db import connection
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        return Response({"status": "healthy", "database": "connected"}, status=status.HTTP_200_OK)
    except Exception as e:
        return Response({"status": "unhealthy", "database": "disconnected", "error": str(e)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]

        for user in get_user_model().objects.filter(email__iexact=email, is_active=True):
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            send_mail(
                subject="Reset your FGC-Olugoke password",
                message=(
                    f"Hello {user.get_username()},\n\n"
                    f"Go to {settings.PASSWORD_RESET_URL} and enter this reset code "
                    "to choose a new password. "
                    "Ignore this email if you did not request a reset.\n\n"
                    f"{uid}.{token}\n"
                ),
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=False,
            )

        return Response(
            {"detail": "If an account exists for that email, a reset code has been sent."},
            status=status.HTTP_200_OK,
        )

class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"detail": "Password has been reset."}, status=status.HTTP_200_OK)

class SundaySchoolClassViewSet(viewsets.ModelViewSet):
    serializer_class = SundaySchoolClassSerializer
    permission_classes = (IsAuthenticatedAdminAccount,)

    def get_permissions(self):
        if self.action in ("list", "retrieve", "roster"):
            return [IsAuthenticatedAdminAccount()]
        return [IsAuthenticatedAdminAccount(), SuperAdminOnly()]

    def get_queryset(self):
        account = account_for(self.request.user)

        queryset = SundaySchoolClass.objects.prefetch_related(
            "teacher_assignments__teacher__user",
        )

        if account.role == AdminAccount.SUPER_ADMIN:
            return queryset

        if is_sunday_school_teacher(account):
            return queryset.filter(
                teacher_assignments__teacher=account,
            ).distinct()

        return queryset.none()

    @transaction.atomic
    def perform_create(self, serializer):
        sunday_class = serializer.save()
        ensure_sunday_school_session(
            sunday_class,
            self.request.user,
        )

    @action(detail=True, methods=("get",))
    def roster(self, request, pk=None):
        sunday_class = self.get_object()

        enrollments = SundaySchoolEnrollment.objects.filter(
            sunday_school_class=sunday_class,
            is_active=True,
        ).select_related("member")

        return Response(
            SundaySchoolEnrollmentSerializer(enrollments, many=True).data
        )

    @action(detail=True, methods=("post",), url_path="teachers")
    @transaction.atomic
    def assign_teacher(self, request, pk=None):
        sunday_class = self.get_object()
        sunday_class = SundaySchoolClass.objects.select_for_update().get(
            pk=sunday_class.pk,
        )
        if not sunday_class.is_active:
            return Response(
                {"detail": "Cannot assign teachers to an archived class."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        teacher_id = request.data.get("teacher_id")

        if not teacher_id:
            return Response(
                {"detail": "teacher_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        teacher = AdminAccount.objects.select_for_update().filter(
            user_id=teacher_id,
            user__is_active=True,
        ).filter(
            Q(role=AdminAccount.SUNDAY_SCHOOL_TEACHER)
            | Q(has_sunday_school_teacher=True)
        ).first()

        if not teacher:
            return Response(
                {"detail": "Sunday School Teacher account not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        existing_class_teacher = SundaySchoolClassTeacher.objects.filter(
            sunday_school_class=sunday_class,
        ).first()
        if existing_class_teacher and existing_class_teacher.teacher_id != teacher.id:
            return Response(
                {"detail": "This class already has an assigned teacher."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if SundaySchoolClassTeacher.objects.filter(
            teacher=teacher,
        ).exclude(sunday_school_class=sunday_class).exists():
            return Response(
                {"detail": "This teacher is already assigned to another class."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        assignment, created = SundaySchoolClassTeacher.objects.get_or_create(
            sunday_school_class=sunday_class,
            teacher=teacher,
        )

        return Response(
            SundaySchoolTeacherSerializer(assignment).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @action(detail=True, methods=("post",), url_path="teachers/remove")
    @transaction.atomic
    def remove_teacher(self, request, pk=None):
        sunday_class = self.get_object()
        SundaySchoolClass.objects.select_for_update().get(pk=sunday_class.pk)
        teacher_id = request.data.get("teacher_id")

        if not teacher_id:
            return Response(
                {"detail": "teacher_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        deleted, _ = SundaySchoolClassTeacher.objects.filter(
            sunday_school_class=sunday_class,
            teacher__user_id=teacher_id,
        ).delete()

        if not deleted:
            return Response(
                {"detail": "Teacher assignment not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        return Response({"detail": "Teacher removed from class."})

    @action(detail=True, methods=("post",), url_path="enrollments")
    @transaction.atomic
    def enroll_member(self, request, pk=None):
        sunday_class = self.get_object()
        sunday_class = SundaySchoolClass.objects.select_for_update().get(
            pk=sunday_class.pk,
        )

        if not sunday_class.is_active:
            return Response(
                {"detail": "Cannot enroll members in an archived class."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        member_id = request.data.get("member_id")

        if not member_id:
            return Response(
                {"detail": "member_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        member = Member.objects.filter(pk=member_id).first()

        if not member:
            return Response(
                {"detail": "Member not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if member.user_id and hasattr(member.user, "admin_account"):
            return Response(
                {"detail": "Admin accounts, including Sunday School teachers, cannot be enrolled as students."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        existing = SundaySchoolEnrollment.objects.filter(
            member=member,
            is_active=True,
        ).first()

        if existing:
            if existing.sunday_school_class_id == sunday_class.id:
                return Response(
                    {"detail": "Member is already enrolled in this class."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            return Response(
                {
                    "detail": "Member already belongs to another class. Use the transfer endpoint."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        enrollment = SundaySchoolEnrollment.objects.create(
            member=member,
            sunday_school_class=sunday_class,
        )

        return Response(
            SundaySchoolEnrollmentSerializer(enrollment).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=("post",), url_path="transfers")
    def transfer_member(self, request, pk=None):
        with transaction.atomic():
            destination = SundaySchoolClass.objects.select_for_update().filter(
                pk=pk,
            ).first()
            if not destination:
                return Response(
                    {"detail": "Destination class not found."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            if not destination.is_active:
                return Response(
                    {"detail": "Cannot transfer members into an archived class."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            member_ids = request.data.get("member_ids")
            source_class_id = request.data.get("source_class_id")
            legacy_member_id = request.data.get("member_id")
            if member_ids is None and legacy_member_id:
                member_ids = [legacy_member_id]
            if not isinstance(member_ids, list) or not member_ids:
                return Response(
                    {"detail": "Select at least one enrolled member to transfer."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                if any(isinstance(member_id, bool) for member_id in member_ids):
                    raise ValueError
                member_ids = [int(member_id) for member_id in member_ids]
                if any(member_id <= 0 for member_id in member_ids):
                    raise ValueError
            except (TypeError, ValueError):
                return Response(
                    {"detail": "member_ids must contain valid member IDs."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if len(set(member_ids)) != len(member_ids):
                return Response(
                    {"detail": "A member can only be selected once."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if source_class_id:
                try:
                    if isinstance(source_class_id, bool):
                        raise ValueError
                    source_class_id = int(source_class_id)
                    if source_class_id <= 0:
                        raise ValueError
                except (TypeError, ValueError):
                    return Response(
                        {"detail": "source_class_id must be a valid class ID."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            if not source_class_id and legacy_member_id:
                source_class_id = (
                    SundaySchoolEnrollment.objects.filter(
                        member_id=legacy_member_id,
                        is_active=True,
                    )
                    .values_list("sunday_school_class_id", flat=True)
                    .first()
                )
            if not source_class_id:
                return Response(
                    {"detail": "source_class_id is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            source = SundaySchoolClass.objects.select_for_update().filter(
                pk=source_class_id,
            ).first()
            if not source:
                return Response(
                    {"detail": "Source class not found."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            if not source.is_active:
                return Response(
                    {"detail": "Cannot transfer members from an archived class."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if source.pk == destination.pk:
                return Response(
                    {"detail": "Choose a different destination class."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            has_destination_members = SundaySchoolEnrollment.objects.filter(
                sunday_school_class=destination,
                is_active=True,
            ).exists()
            has_destination_teacher = SundaySchoolClassTeacher.objects.filter(
                sunday_school_class=destination,
            ).exists()
            if has_destination_members or has_destination_teacher:
                return Response(
                    {"detail": "The destination class must be empty and have no assigned teacher."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            enrollments = list(
                SundaySchoolEnrollment.objects.select_for_update().filter(
                    sunday_school_class=source,
                    member_id__in=member_ids,
                    is_active=True,
                )
            )
            if len(enrollments) != len(member_ids):
                return Response(
                    {"detail": "Every selected member must still be enrolled in the source class."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            transfer_teacher = request.data.get("transfer_teacher", False)
            if not isinstance(transfer_teacher, bool):
                return Response(
                    {"detail": "transfer_teacher must be a boolean."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            teacher_assignment = None
            if transfer_teacher:
                teacher_assignment = (
                    SundaySchoolClassTeacher.objects.select_for_update()
                    .select_related("teacher")
                    .filter(sunday_school_class=source)
                    .first()
                )
                if not teacher_assignment:
                    return Response(
                        {"detail": "The source class has no teacher to transfer."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            now = timezone.now()
            SundaySchoolEnrollment.objects.filter(
                pk__in=[enrollment.pk for enrollment in enrollments],
            ).update(is_active=False, ended_at=now)
            SundaySchoolEnrollment.objects.bulk_create(
                [
                    SundaySchoolEnrollment(
                        member_id=enrollment.member_id,
                        sunday_school_class=destination,
                    )
                    for enrollment in enrollments
                ]
            )

            if teacher_assignment:
                teacher_assignment.delete()
                SundaySchoolClassTeacher.objects.create(
                    sunday_school_class=destination,
                    teacher=teacher_assignment.teacher,
                )

        return Response(
            {
                "detail": "Selected members transferred successfully.",
                "transferred_member_ids": [enrollment.member_id for enrollment in enrollments],
                "teacher_transferred": bool(teacher_assignment),
            },
            status=status.HTTP_201_CREATED,
        )

    def perform_destroy(self, instance):
        raise PermissionDenied(
            "Sunday School classes cannot be deleted. Archive them instead."
        )

class SundaySchoolSessionViewSet(viewsets.ModelViewSet):
    serializer_class = SundaySchoolSessionSerializer
    permission_classes = (IsAuthenticatedAdminAccount,)

    def get_queryset(self):
        account = account_for(self.request.user)

        queryset = SundaySchoolSession.objects.select_related(
            "sunday_school_class",
            "created_by",
            "submitted_by",
        ).prefetch_related(
            "attendance_entries__member",
            "attendance_entries__recorded_by",
            "guests__recorded_by",
        )

        if account.role == AdminAccount.SUPER_ADMIN:
            return queryset

        if is_sunday_school_teacher(account):
            return queryset.filter(
                sunday_school_class__teacher_assignments__teacher=account,
            ).distinct()

        return queryset.none()

    def _ensure_teacher_window_open(self, session_date):
        account = account_for(self.request.user)

        # Super Admin is not restricted by the Monday deadline.
        if not is_sunday_school_teacher(account):
            return

        local_now = lagos_now()
        if (
            session_date != local_now.date()
            or not is_sunday_school_window_open(local_now)
        ):
            raise PermissionDenied(
                "Sunday School attendance is available to teachers only "
                "on Sunday from 6:00 AM until 11:59 PM Nigeria time."
            )

    def _ensure_session_editable(self, session):
        if not is_session_editable(session):
            raise PermissionDenied(
                "This attendance session is locked. The Super Admin must reopen it before editing."
            )

        if session.status == SundaySchoolSession.REOPENED:
            return

        local_now = lagos_now()
        if (
            session.date != local_now.date()
            or not is_sunday_school_window_open(local_now)
        ):
            raise PermissionDenied(
                "Sunday School attendance can only be edited on Sunday from 6:00 AM until 11:59 PM Nigeria time."
            )

    def _class_roster(self, session):
        return Member.objects.filter(
            sunday_school_enrollments__sunday_school_class=session.sunday_school_class,
            sunday_school_enrollments__enrolled_at__date__lte=session.date,
        ).filter(
            Q(
                sunday_school_enrollments__ended_at__isnull=True,
            )
            | Q(
                sunday_school_enrollments__ended_at__date__gt=session.date,
            )
        ).distinct().order_by("last_name", "first_name")

    def perform_create(self, serializer):
        account = account_for(self.request.user)

        is_teacher = is_sunday_school_teacher(account)
        if account.role != AdminAccount.SUPER_ADMIN and not is_teacher:
            raise PermissionDenied(
                "You do not have access to Sunday School."
            )

        sunday_class = serializer.validated_data["sunday_school_class"]
        self._ensure_teacher_window_open(
            serializer.validated_data["date"]
        )

        if is_teacher:
            assigned = SundaySchoolClassTeacher.objects.filter(
                sunday_school_class=sunday_class,
                teacher=account,
            ).exists()

            if not assigned:
                raise PermissionDenied(
                    "You are not assigned to this Sunday School class."
                )

        session, _ = ensure_sunday_school_session(
            sunday_class,
            self.request.user,
        )
        if not session:
            raise PermissionDenied(
                "Sunday School sessions can only be opened on Sunday "
                "from 6:00 AM until 11:59 PM Nigeria time."
            )
        serializer.instance = session

    def perform_update(self, serializer):
        session = self.get_object()
        self._ensure_session_editable(session)

        serializer.save()

    def perform_destroy(self, instance):
        self._ensure_session_editable(instance)

        instance.delete()

    @action(detail=True, methods=("get",))
    def roster(self, request, pk=None):
        session = self.get_object()
        members = self._class_roster(session)

        entries = {
            entry.member_id: entry.status
            for entry in SundaySchoolAttendanceEntry.objects.filter(
                session=session,
            )
        }

        results = []

        for member in members:
            data = AttendanceMemberSerializer(member).data
            data["attendance_status"] = entries.get(
                member.id,
                "not_recorded",
            )
            results.append(data)

        present = sum(
            1 for item in results
            if item["attendance_status"] == SundaySchoolAttendanceEntry.PRESENT
        )
        absent = sum(
            1 for item in results
            if item["attendance_status"] == SundaySchoolAttendanceEntry.ABSENT
        )

        return Response({
            "total_members": len(results),
            "present": present,
            "absent": absent,
            "not_recorded": len(results) - present - absent,
            "members": results,
        })

    @action(detail=True, methods=("post",), url_path="entries")
    def record_entry(self, request, pk=None):
        session = self.get_object()
        self._ensure_session_editable(session)

        member_id = request.data.get("member_id")
        entry_status = request.data.get("status")

        if not member_id or entry_status not in (
            SundaySchoolAttendanceEntry.PRESENT,
            SundaySchoolAttendanceEntry.ABSENT,
            "not_recorded",
        ):
            return Response(
                {"detail": "Provide a valid member_id and status."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        member = self._class_roster(session).filter(pk=member_id).first()

        if not member:
            return Response(
                {"detail": "Member is not enrolled in this class for this session date."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if entry_status == "not_recorded":
            SundaySchoolAttendanceEntry.objects.filter(
                session=session,
                member=member,
            ).delete()

            return Response({"detail": "Attendance entry cleared."})

        entry, _ = SundaySchoolAttendanceEntry.objects.update_or_create(
            session=session,
            member=member,
            defaults={
                "status": entry_status,
                "recorded_by": request.user,
            },
        )

        return Response(
            SundaySchoolAttendanceEntrySerializer(entry).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=("post",), url_path="guests")
    def add_guest(self, request, pk=None):
        session = self.get_object()
        self._ensure_session_editable(session)

        serializer = SundaySchoolGuestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        guest = serializer.save(
            session=session,
            recorded_by=request.user,
        )

        return Response(
            SundaySchoolGuestSerializer(guest).data,
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=True,
        methods=("delete",),
        url_path=r"guests/(?P<guest_id>[^/.]+)",
    )
    def remove_guest(self, request, pk=None, guest_id=None):
        session = self.get_object()
        self._ensure_session_editable(session)

        guest = SundaySchoolGuest.objects.filter(
            pk=guest_id,
            session=session,
        ).first()

        if not guest:
            return Response(
                {"detail": "Guest not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        guest.delete()
        return Response({"detail": "Guest removed."})

    @action(detail=True, methods=("post",))
    def submit(self, request, pk=None):
        session = self.get_object()
        self._ensure_session_editable(session)
        if session.status == SundaySchoolSession.SUBMITTED:
            return Response(
                {"detail": "This session has already been submitted."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        session.status = SundaySchoolSession.SUBMITTED
        session.reopened_until = None
        session.submitted_by = request.user
        session.submitted_at = timezone.now()
        session.save(
            update_fields=(
                "status",
                "submitted_by",
                "submitted_at",
                "reopened_until",
                "updated_at",
            )
        )

        return Response(SundaySchoolSessionSerializer(session).data)

    @action(detail=True, methods=("post",))
    def reopen(self, request, pk=None):
        if account_for(request.user).role != AdminAccount.SUPER_ADMIN:
            raise PermissionDenied(
                "Only the Super Admin can reopen a Sunday School session."
            )

        session = self.get_object()
        current_status = effective_session_status(session)
        if current_status not in (
            SundaySchoolSession.SUBMITTED,
            SundaySchoolSession.LOCKED,
        ):
            return Response(
                {"detail": "Only submitted or time-locked sessions can be reopened."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        duration_hours, expires_at = reopen_expiry(
            request.data.get(
                "duration_hours",
                DEFAULT_REOPEN_DURATION_HOURS,
            )
        )
        session.status = SundaySchoolSession.REOPENED
        session.reopened_by = request.user
        session.reopened_until = expires_at
        session.save(
            update_fields=(
                "status",
                "reopened_by",
                "reopened_until",
                "updated_at",
            )
        )

        ActivityLog.objects.create(
            admin=request.user,
            description=(
                f"Reopened Sunday School session for {session.sunday_school_class.name} "
                f"on {session.date} for {duration_hours} hour(s)."
            ),
        )

        return Response(SundaySchoolSessionSerializer(session).data)
