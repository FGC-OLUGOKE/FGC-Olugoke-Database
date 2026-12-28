import secrets
from urllib.parse import urlparse
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import serializers
from .models import ActivityLog, AdminAccount, Announcement, ApprovalRequest, AttendanceRecord, ChurchEvent, Department, DepartmentReport, Member, Notification, Pastorate, AttendanceSession, AttendanceEntry, AttendanceGuest, AttendanceAuditLog, SundaySchoolClass, SundaySchoolClassTeacher, SundaySchoolEnrollment, SundaySchoolSession, SundaySchoolAttendanceEntry, SundaySchoolGuest
from .attendance_scheduling import effective_session_status, lagos_now
from .email_notifications import send_admin_account_created_email


class DepartmentSerializer(serializers.ModelSerializer):
    memberCount = serializers.SerializerMethodField()
    pastorateId = serializers.PrimaryKeyRelatedField(source="pastorate", queryset=Pastorate.objects.all(), required=False, allow_null=True)
    pastorateName = serializers.CharField(source="pastorate.name", read_only=True)
    departmentAdmin = serializers.SerializerMethodField()
    pastorateAdmin = serializers.SerializerMethodField()
    class Meta:
        model = Department
        fields = ("id", "name", "description", "leader", "memberCount", "pastorateId", "pastorateName", "departmentAdmin", "pastorateAdmin")

    def get_memberCount(self, obj):
        return getattr(obj, "member_count", obj.members.count())

    def get_departmentAdmin(self, obj):
        account = next((item for item in obj.admins.all() if item.role == AdminAccount.DEPARTMENT_ADMIN), None)
        if not account:
            return None
        return {"id": account.user_id, "name": account.user.get_full_name() or account.user.email, "email": account.user.email}

    def get_pastorateAdmin(self, obj):
        account = next((item for item in obj.pastorate_admins.all()), None)
        if not account:
            return None
        return {"id": account.user_id, "name": account.user.get_full_name() or account.user.email, "email": account.user.email}


class PastorateSerializer(serializers.ModelSerializer):
    departmentCount = serializers.IntegerField(source="departments.count", read_only=True)

    class Meta:
        model = Pastorate
        fields = ("id", "name", "description", "departmentCount")

def validate_photo_url(value):
    if not value:
        return value

    parsed = urlparse(value)

    if (
        parsed.scheme not in ("http", "https")
        or not parsed.netloc
        or value.startswith("data:")
    ):
        raise serializers.ValidationError(
            "Photo must be a valid HTTP or HTTPS URL. Upload the image first."
        )

    return value

class MemberSerializer(serializers.ModelSerializer):
    userId = serializers.IntegerField(source="user_id", read_only=True, allow_null=True)
    departments = serializers.SlugRelatedField(slug_field="name", many=True, queryset=Department.objects.all(), required=False)
    category = serializers.ChoiceField(choices=AdminAccount.CATEGORY_CHOICES, required=True)
    firstName = serializers.CharField(source="first_name")
    lastName = serializers.CharField(source="last_name")
    dateOfBirth = serializers.DateField(source="date_of_birth")
    photoUrl = serializers.CharField(
        source="photo_url",
        required=False,
        allow_blank=True,
        validators=[validate_photo_url],
    )
    maritalStatus = serializers.CharField(source="marital_status", required=False, allow_blank=True)
    dateJoined = serializers.DateField(source="date_joined", required=False, allow_null=True)
    cellGroup = serializers.CharField(source="cell_group", required=False, allow_blank=True)
    serviceUnit = serializers.CharField(source="service_unit", required=False, allow_blank=True)
    isAdmin = serializers.SerializerMethodField()
    class Meta:
        model = Member
        fields = ("id", "userId", "photoUrl", "firstName", "lastName", "gender", "dateOfBirth", "maritalStatus", "phone", "email", "address", "category", "departments", "status", "dateJoined", "baptized", "worker", "cellGroup", "serviceUnit", "created_at", "updated_at", "isAdmin")
        read_only_fields = ("created_at", "updated_at", "isAdmin")
    
    def get_isAdmin(self, obj):
        return bool(obj.user and hasattr(obj.user, 'admin_account'))

class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()

class PasswordResetConfirmSerializer(serializers.Serializer):
    code = serializers.CharField()
    new_password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        uid, separator, token = attrs["code"].strip().partition(".")
        if not separator:
            raise serializers.ValidationError({"code": "Invalid reset code."})

        try:
            user_id = force_str(urlsafe_base64_decode(uid))
            user = get_user_model().objects.get(pk=user_id)
        except (ValueError, TypeError, get_user_model().DoesNotExist):
            raise serializers.ValidationError({"code": "Invalid reset code."})

        if not default_token_generator.check_token(user, token):
            raise serializers.ValidationError({"code": "Invalid or expired reset code."})

        try:
            validate_password(attrs["new_password"], user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)})

        attrs["user"] = user
        return attrs

    def save(self):
        user = self.validated_data["user"]
        user.set_password(self.validated_data["new_password"])
        user.save(update_fields=["password"])
        return user

class AdminAccountSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(source="user.id", read_only=True)
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source="user.email")
    scope = serializers.SerializerMethodField()
    scopeLabel = serializers.SerializerMethodField()
    departmentId = serializers.PrimaryKeyRelatedField(source="department", queryset=Department.objects.all(), write_only=True, required=False, allow_null=True)
    departmentIds = serializers.PrimaryKeyRelatedField(source="departments", queryset=Department.objects.all(), many=True, write_only=True, required=False)
    departments = serializers.SerializerMethodField()
    pastorateId = serializers.PrimaryKeyRelatedField(source="pastorate", queryset=Pastorate.objects.all(), required=False, allow_null=True)
    pastorate = serializers.SerializerMethodField()
    isSundaySchoolTeacher = serializers.BooleanField(
        source="has_sunday_school_teacher",
        required=False,
    )
    category = serializers.ChoiceField(choices=AdminAccount.CATEGORY_CHOICES, write_only=True, required=False, allow_null=True)
    password = serializers.CharField(source="user.password", write_only=True, required=False, min_length=8)
    role = serializers.ChoiceField(choices=AdminAccount.ROLE_CHOICES, required=False, default=AdminAccount.DEPARTMENT_ADMIN)
    mustSetPassword = serializers.BooleanField(source="must_set_password", read_only=True)
    photoUrl = serializers.CharField(
        source="profile_photo_url",
        required=False,
        allow_blank=True,
        validators=[validate_photo_url],
    )
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    lastLogin = serializers.DateTimeField(source="user.last_login", read_only=True)
    isActive = serializers.BooleanField(source="user.is_active", required=False)
    class Meta:
        model = AdminAccount
        fields = ("id", "name", "email", "role", "scope", "scopeLabel", "departmentId", "departmentIds", "departments", "pastorateId", "pastorate", "isSundaySchoolTeacher", "category", "password", "mustSetPassword", "photoUrl", "createdAt", "lastLogin", "isActive")
        read_only_fields = ()

    def to_internal_value(self, data):
        data = data.copy()
        if "roles" in data:
            raise serializers.ValidationError(
                {"roles": "An account may have only one primary administrative role."}
            )
        scope = data.get("scope")
        role = data.get("role", self.instance.role if self.instance else AdminAccount.DEPARTMENT_ADMIN)
        if scope:
            if role == AdminAccount.DEPARTMENT_ADMIN:
                department = Department.objects.filter(name=scope).first()
                if not department:
                    raise serializers.ValidationError({"scope": "Unknown department."})
                data["departmentId"] = department.pk
            elif role == AdminAccount.CATEGORY_ADMIN:
                data["category"] = scope
            elif role == AdminAccount.PASTORATE:
                if isinstance(scope, list):
                    data["departmentIds"] = [department.pk for department in Department.objects.filter(name__in=scope)]
                    pastorates = Pastorate.objects.filter(departments__name__in=scope).distinct()
                    if pastorates.count() == 1:
                        data["pastorateId"] = pastorates.first().pk
        return super().to_internal_value(data)
    def get_name(self, obj):
        return obj.user.get_full_name() or obj.user.email

    def get_departments(self, obj):
        if obj.role != AdminAccount.PASTORATE:
            return []
        return [department.name for department in obj.departments.all()] if obj.pastorate_id else []

    def get_pastorate(self, obj):
        return obj.pastorate.name if obj.pastorate_id else None

    def get_scope(self, obj):
        if obj.role == AdminAccount.PASTORATE:
            return [department.name for department in obj.departments.all()] if obj.pastorate_id else []
        if obj.role == AdminAccount.SUNDAY_SCHOOL_TEACHER:
            return "Sunday School"
        return obj.department.name if obj.department_id else obj.category

    def get_scopeLabel(self, obj):
        if obj.role == AdminAccount.SUPER_ADMIN:
            return "Entire Church"
        if obj.role == AdminAccount.MANAGING_DEPARTMENTS:
            return "All Departments"
        if obj.role == AdminAccount.PASTORATE:
            departments = [department.name for department in obj.departments.all()]
            return ", ".join(departments) if departments else "No departments assigned"
        if obj.role == AdminAccount.SUNDAY_SCHOOL_TEACHER:
            return "Sunday School"
        return obj.department.name if obj.department_id else obj.category
    def validate_email(self, value):
        email = value.strip().lower()
        User = get_user_model()
        existing = User.objects.filter(username__iexact=email)
        if self.instance:
            existing = existing.exclude(pk=self.instance.user_id)
        if existing.exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return email
    def validate(self, attrs):
        role = attrs.get("role", self.instance.role if self.instance else AdminAccount.DEPARTMENT_ADMIN)
        has_sunday_school_teacher = attrs.get(
            "has_sunday_school_teacher",
            self.instance.has_sunday_school_teacher if self.instance else False,
        )
        if role == AdminAccount.SUNDAY_SCHOOL_TEACHER:
            has_sunday_school_teacher = True
            attrs["has_sunday_school_teacher"] = True
        elif has_sunday_school_teacher and role not in (
            AdminAccount.CATEGORY_ADMIN,
            AdminAccount.DEPARTMENT_ADMIN,
            AdminAccount.PASTORATE,
        ):
            raise serializers.ValidationError({
                "isSundaySchoolTeacher": "Only Category, Departmental, or Pastorate Admins may also be Sunday School Teachers."
            })
        department = attrs.get("department", self.instance.department if self.instance else None)
        category = attrs.get("category", self.instance.category if self.instance else None)
        pastorate = attrs.get("pastorate", self.instance.pastorate if self.instance else None)
        if role == AdminAccount.CATEGORY_ADMIN:
            department = None
            attrs["department"] = None
        elif role == AdminAccount.DEPARTMENT_ADMIN:
            category = None
            attrs["category"] = None
        elif role in (
            AdminAccount.SUPER_ADMIN,
            AdminAccount.MANAGING_DEPARTMENTS,
            AdminAccount.PASTORATE,
            AdminAccount.SUNDAY_SCHOOL_TEACHER,
        ):
            department = None
            category = None
            attrs["department"] = None
            attrs["category"] = None

        if role == AdminAccount.SUNDAY_SCHOOL_TEACHER:
            pastorate = None
            attrs["pastorate"] = None
            attrs["departments"] = []
        if role != AdminAccount.PASTORATE:
            pastorate = None
            attrs["pastorate"] = None
        if role == AdminAccount.DEPARTMENT_ADMIN and not department:
            raise serializers.ValidationError({"departmentId": "A Departmental Admin must be assigned to a department."})
        if role == AdminAccount.DEPARTMENT_ADMIN and department:
            occupied = AdminAccount.objects.filter(
                role=AdminAccount.DEPARTMENT_ADMIN,
                department=department,
            ).exclude(pk=self.instance.pk if self.instance else None)
            if occupied.exists():
                raise serializers.ValidationError(
                    {"departmentId": "This department already has a Department Admin."}
                )
        if role == AdminAccount.CATEGORY_ADMIN and not category:
            raise serializers.ValidationError({"category": "A Category Admin must be assigned to a category."})
        if role == AdminAccount.SUPER_ADMIN and (department or category):
            raise serializers.ValidationError({"scope": "A Super Admin cannot have a scope."})
        if role == AdminAccount.CATEGORY_ADMIN and department:
            raise serializers.ValidationError({"departmentId": "A Category Admin cannot be assigned to a department."})
        if role == AdminAccount.DEPARTMENT_ADMIN and category:
            raise serializers.ValidationError({"category": "A Departmental Admin cannot be assigned to a category."})
        if role == AdminAccount.MANAGING_DEPARTMENTS and attrs.get("departments"):
            raise serializers.ValidationError({"departmentIds": "Managing Departments accounts are read-only and cannot be assigned departments."})
        if role == AdminAccount.PASTORATE and not pastorate:
            departments = attrs.get("departments", self.instance.departments.all() if self.instance else Department.objects.none())
            pastorate_ids = set(departments.values_list("pastorate_id", flat=True)) if hasattr(departments, "values_list") else {department.pastorate_id for department in departments}
            pastorate_ids.discard(None)
            if len(pastorate_ids) == 1:
                pastorate = Pastorate.objects.get(pk=next(iter(pastorate_ids)))
                attrs["pastorate"] = pastorate
            elif departments:
                pastorate, _ = Pastorate.objects.get_or_create(name="General Pastorate")
                Department.objects.filter(pk__in=[department.pk for department in departments], pastorate__isnull=True).update(pastorate=pastorate)
                attrs["pastorate"] = pastorate
            else:
                pastorate, _ = Pastorate.objects.get_or_create(name="General Pastorate")
                attrs["pastorate"] = pastorate
        pastorate = attrs.get("pastorate", pastorate)
        if role == AdminAccount.PASTORATE and not attrs.get("pastorate"):
            raise serializers.ValidationError({"pastorateId": "A Pastorate Admin must be assigned to one pastorate."})
        if role == AdminAccount.PASTORATE:
            departments = attrs.get("departments", self.instance.departments.all() if self.instance else Department.objects.none())
            department_queryset = departments if hasattr(departments, "exclude") else Department.objects.filter(pk__in=[department.pk for department in departments])
            if pastorate and department_queryset.filter(pastorate__isnull=False).exclude(pastorate=pastorate).exists():
                raise serializers.ValidationError({"departmentIds": "All assigned departments must belong to the selected pastorate."})
            occupied = AdminAccount.objects.filter(
                role=AdminAccount.PASTORATE,
                departments__in=department_queryset,
            ).exclude(pk=self.instance.pk if self.instance else None)
            if occupied.exists():
                raise serializers.ValidationError({"departmentIds": "One or more selected departments are already assigned to another Pastorate Admin."})
        return attrs
    @transaction.atomic
    def create(self, validated_data):
        user_data = validated_data.pop("user")
        departments = validated_data.pop("departments", [])
        role = validated_data.pop("role", AdminAccount.DEPARTMENT_ADMIN)
        name = self.initial_data.get("name", "").strip()
        user_data.pop("password", None)
        password = secrets.token_urlsafe(18)
        if not name: raise serializers.ValidationError({"name": "Name is required."})
        parts = name.split(maxsplit=1); User = get_user_model()
        user = User.objects.create_user(username=user_data["email"], email=user_data["email"], first_name=parts[0], last_name=parts[1] if len(parts) > 1 else "", password=password)
        account = AdminAccount.objects.create(user=user, role=role, **validated_data)
        if role == AdminAccount.PASTORATE:
            if account.pastorate_id:
                account.departments.set(departments)
        else:
            account.departments.set([])
        account.must_set_password = True
        account.save(update_fields=("must_set_password",))
        send_admin_account_created_email(user, password)
        return account
    @transaction.atomic
    def update(self, instance, validated_data):
        had_teacher_access = (
            instance.role == AdminAccount.SUNDAY_SCHOOL_TEACHER
            or instance.has_sunday_school_teacher
        )
        user_data = validated_data.pop("user", {}); name = self.initial_data.get("name")
        if name is not None:
            parts = name.strip().split(maxsplit=1); instance.user.first_name = parts[0] if parts else ""; instance.user.last_name = parts[1] if len(parts) > 1 else ""
        if "email" in user_data: instance.user.email = instance.user.username = user_data["email"]
        if "is_active" in user_data: instance.user.is_active = user_data["is_active"]
        if user_data.get("password"): instance.user.set_password(user_data["password"])
        instance.user.save()
        account = super().update(instance, validated_data)
        if account.role != AdminAccount.PASTORATE:
            account.departments.clear()
        if (
            had_teacher_access
            and account.role != AdminAccount.SUNDAY_SCHOOL_TEACHER
            and not account.has_sunday_school_teacher
        ):
            account.sunday_school_assignments.all().delete()
        return account


class AnnouncementSerializer(serializers.ModelSerializer):
    department = serializers.SlugRelatedField(slug_field="name", queryset=Department.objects.all(), required=False, allow_null=True)
    authorName = serializers.CharField(source="author.get_full_name", read_only=True)
    class Meta:
        model = Announcement
        fields = ("id", "title", "body", "department", "authorName", "created_at")
        read_only_fields = ("authorName", "created_at")


class DepartmentReportSerializer(serializers.ModelSerializer):
    department = serializers.SlugRelatedField(slug_field="name", queryset=Department.objects.all(), required=False)
    submittedBy = serializers.CharField(source="submitted_by.get_full_name", read_only=True)
    class Meta:
        model = DepartmentReport
        fields = ("id", "department", "subject", "body", "submittedBy", "created_at")
        read_only_fields = ("submittedBy", "created_at")


class AttendanceRecordSerializer(serializers.ModelSerializer):
    week = serializers.SerializerMethodField()
    total = serializers.SerializerMethodField()
    department = serializers.SlugRelatedField(slug_field="name", queryset=Department.objects.all(), required=False, allow_null=True)

    class Meta:
        model = AttendanceRecord
        fields = ("id", "date", "week", "adults", "youth", "teenagers", "children", "total", "department")
        read_only_fields = ("week", "total")
        validators = []

    def get_week(self, obj):
        return obj.date.strftime("%b %d")

    def get_total(self, obj):
        return obj.adults + obj.youth + obj.teenagers + obj.children

class AttendanceMemberSerializer(serializers.ModelSerializer):
    class Meta:
        model = Member
        fields = ("id", "first_name", "last_name", "category")


class AttendanceEntrySerializer(serializers.ModelSerializer):
    member = AttendanceMemberSerializer(read_only=True)
    recorded_by_name = serializers.CharField(
        source="recorded_by.get_full_name",
        read_only=True,
    )

    class Meta:
        model = AttendanceEntry
        fields = (
            "id",
            "member",
            "status",
            "recorded_by_name",
            "created_at",
            "updated_at",
        )


class AttendanceGuestSerializer(serializers.ModelSerializer):
    recorded_by_name = serializers.CharField(
        source="recorded_by.get_full_name",
        read_only=True,
    )

    class Meta:
        model = AttendanceGuest
        fields = (
            "id",
            "full_name",
            "notes",
            "recorded_by_name",
            "created_at",
        )
        read_only_fields = ("created_at", "recorded_by_name")


class AttendanceAuditLogSerializer(serializers.ModelSerializer):
    performed_by_name = serializers.CharField(
        source="performed_by.get_full_name",
        read_only=True,
    )

    class Meta:
        model = AttendanceAuditLog
        fields = (
            "id",
            "action",
            "details",
            "performed_by_name",
            "created_at",
        )

class AttendanceSessionSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()
    reopened_until = serializers.DateTimeField(read_only=True)
    entries = AttendanceEntrySerializer(many=True, read_only=True)
    guests = AttendanceGuestSerializer(many=True, read_only=True)
    audit_logs = AttendanceAuditLogSerializer(many=True, read_only=True)

    created_by_name = serializers.CharField(
        source="created_by.get_full_name",
        read_only=True,
    )
    submitted_by_name = serializers.CharField(
        source="submitted_by.get_full_name",
        read_only=True,
    )

    class Meta:
        model = AttendanceSession
        fields = (
            "id",
            "date",
            "service_type",
            "stage",
            "title",
            "notes",
            "status",
            "reopened_until",
            "entries",
            "guests",
            "audit_logs",
            "created_by",
            "created_by_name",
            "submitted_by",
            "submitted_by_name",
            "created_at",
            "updated_at",
            "submitted_at",
        )
        read_only_fields = (
            "status",
            "created_by",
            "submitted_by",
            "created_at",
            "updated_at",
            "submitted_at",
        )

    def validate(self, attrs):
        instance = getattr(self, "instance", None)
        if instance:
            immutable_fields = (
                ("date", instance.date),
                ("service_type", instance.service_type),
                ("stage", instance.stage),
            )
            for field, current_value in immutable_fields:
                if attrs.get(field, current_value) != current_value:
                    raise serializers.ValidationError({
                        field: "An attendance session's date, type, and stage cannot be changed after creation."
                    })

        service_type = attrs.get(
            "service_type",
            instance.service_type if instance else None,
        )
        stage = attrs.get(
            "stage",
            instance.stage if instance else AttendanceSession.NO_STAGE,
        )
        title = attrs.get(
            "title",
            instance.title if instance else "",
        )

        title = (title or "").strip()

        if not instance:
            local_now = lagos_now()
            session_date = attrs.get("date")

            if session_date != local_now.date():
                raise serializers.ValidationError({
                    "date": "Attendance sessions can only be created on their scheduled date."
                })

            if local_now.hour < 6:
                raise serializers.ValidationError({
                    "date": "Attendance sessions open at 6:00 AM Nigeria time."
                })

            scheduled_weekdays = {
                AttendanceSession.SUNDAY: 6,
                AttendanceSession.TUESDAY: 1,
                AttendanceSession.THURSDAY: 3,
            }
            if service_type in scheduled_weekdays:
                if local_now.hour < 6:
                    raise serializers.ValidationError({
                        "date": "Attendance sessions open at 6:00 AM Nigeria time."
                    })
                if session_date.weekday() != scheduled_weekdays[service_type]:
                    raise serializers.ValidationError({
                        "date": "This attendance type can only be created on its scheduled day."
                    })

        if service_type == AttendanceSession.SUNDAY:
            if stage not in (
                AttendanceSession.PRE_SERMON,
                AttendanceSession.POST_SERMON,
            ):
                raise serializers.ValidationError({
                    "stage": "Sunday attendance must be Pre-Sermon or Post-Sermon."
                })

            if title:
                raise serializers.ValidationError({
                    "title": "Sunday sessions cannot have a custom title."
                })

        elif stage != AttendanceSession.NO_STAGE:
            raise serializers.ValidationError({
                "stage": "Only Sunday services can have attendance stages."
            })

        if service_type == AttendanceSession.SPECIAL and not title:
            raise serializers.ValidationError({
                "title": "A special programme must have a title."
            })

        if service_type != AttendanceSession.SPECIAL and title:
            raise serializers.ValidationError({
                "title": "Only special programmes can have a custom title."
            })

        attrs["title"] = title

        return attrs

    def get_status(self, obj):
        return effective_session_status(obj)

        
class ChurchEventSerializer(serializers.ModelSerializer):
    department = serializers.SlugRelatedField(slug_field="name", queryset=Department.objects.all(), required=False, allow_null=True)

    class Meta:
        model = ChurchEvent
        fields = ("id", "name", "type", "date", "time", "location", "department")


class ApprovalRequestSerializer(serializers.ModelSerializer):
    memberId = serializers.PrimaryKeyRelatedField(source="member", queryset=Member.objects.all())
    memberName = serializers.SerializerMethodField()
    requestedBy = serializers.SerializerMethodField()
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    reviewedAt = serializers.DateTimeField(source="reviewed_at", read_only=True)
    rejectionReason = serializers.CharField(source="rejection_reason", read_only=True)

    class Meta:
        model = ApprovalRequest
        fields = ("id", "type", "memberId", "memberName", "requestedBy", "pastorate", "changes", "reason", "rejectionReason", "status", "createdAt", "reviewedAt")
        read_only_fields = ("status",)
    pastorate = serializers.CharField(source="pastorate.name", read_only=True)

    def get_memberName(self, obj):
        return f"{obj.member.first_name} {obj.member.last_name}" if obj.member else "Deleted member"

    def get_requestedBy(self, obj):
        account = getattr(obj.requested_by, "admin_account", None)
        if not account:
            return {"id": obj.requested_by_id, "name": obj.requested_by.get_full_name() or obj.requested_by.email, "role": None, "scope": None}
        return AdminAccountSerializer(account).data


class NotificationSerializer(serializers.ModelSerializer):
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    readAt = serializers.DateTimeField(source="read_at", read_only=True)

    class Meta:
        model = Notification
        fields = ("id", "title", "message", "createdAt", "readAt")


class ActivityLogSerializer(serializers.ModelSerializer):
    timestamp = serializers.DateTimeField(source="created_at", read_only=True)
    admin = serializers.SerializerMethodField()

    class Meta:
        model = ActivityLog
        fields = ("id", "description", "timestamp", "admin")

    def get_admin(self, obj):
        return obj.admin.get_full_name() or obj.admin.email if obj.admin else "System"

class SundaySchoolTeacherSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="teacher.user_id", read_only=True)
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source="teacher.user.email", read_only=True)

    class Meta:
        model = SundaySchoolClassTeacher
        fields = ("id", "user_id", "name", "email", "assigned_at")

    def get_name(self, obj):
        return obj.teacher.user.get_full_name() or obj.teacher.user.email


class SundaySchoolClassSerializer(serializers.ModelSerializer):
    teachers = serializers.SerializerMethodField()
    active_member_count = serializers.SerializerMethodField()
    active_member_ids = serializers.SerializerMethodField()

    class Meta:
        model = SundaySchoolClass
        fields = (
            "id",
            "name",
            "description",
            "is_active",
            "teachers",
            "active_member_count",
            "active_member_ids",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("created_at", "updated_at")

    def get_teachers(self, obj):
        assignments = obj.teacher_assignments.select_related("teacher__user")
        return SundaySchoolTeacherSerializer(assignments, many=True).data

    def get_active_member_count(self, obj):
        return obj.enrollments.filter(is_active=True).count()

    def get_active_member_ids(self, obj):
        return list(
            obj.enrollments.filter(is_active=True).values_list("member_id", flat=True)
        )


class SundaySchoolEnrollmentSerializer(serializers.ModelSerializer):
    member = AttendanceMemberSerializer(read_only=True)
    class_name = serializers.CharField(
        source="sunday_school_class.name",
        read_only=True,
    )

    class Meta:
        model = SundaySchoolEnrollment
        fields = (
            "id",
            "member",
            "sunday_school_class",
            "class_name",
            "enrolled_at",
            "ended_at",
            "is_active",
        )
        read_only_fields = fields


class SundaySchoolAttendanceEntrySerializer(serializers.ModelSerializer):
    member = AttendanceMemberSerializer(read_only=True)
    recorded_by_name = serializers.CharField(
        source="recorded_by.get_full_name",
        read_only=True,
    )

    class Meta:
        model = SundaySchoolAttendanceEntry
        fields = (
            "id",
            "member",
            "status",
            "recorded_by_name",
            "recorded_at",
        )


class SundaySchoolGuestSerializer(serializers.ModelSerializer):
    recorded_by_name = serializers.CharField(
        source="recorded_by.get_full_name",
        read_only=True,
    )

    class Meta:
        model = SundaySchoolGuest
        fields = (
            "id",
            "name",
            "gender",
            "recorded_by_name",
            "recorded_at",
        )
        read_only_fields = ("recorded_by_name", "recorded_at")


class SundaySchoolSessionSerializer(serializers.ModelSerializer):
    status = serializers.SerializerMethodField()
    reopened_until = serializers.DateTimeField(read_only=True)
    class_id = serializers.PrimaryKeyRelatedField(
        source="sunday_school_class",
        queryset=SundaySchoolClass.objects.all(),
    )
    class_name = serializers.CharField(
        source="sunday_school_class.name",
        read_only=True,
    )
    entries = SundaySchoolAttendanceEntrySerializer(
        source="attendance_entries",
        many=True,
        read_only=True,
    )
    guests = SundaySchoolGuestSerializer(many=True, read_only=True)
    created_by_name = serializers.CharField(
        source="created_by.get_full_name",
        read_only=True,
    )
    submitted_by_name = serializers.CharField(
        source="submitted_by.get_full_name",
        read_only=True,
    )
    reopened_by_name = serializers.CharField(
        source="reopened_by.get_full_name",
        read_only=True,
    )

    class Meta:
        model = SundaySchoolSession
        fields = (
            "id",
            "class_id",
            "class_name",
            "date",
            "status",
            "entries",
            "guests",
            "created_by",
            "created_by_name",
            "submitted_by",
            "submitted_by_name",
            "reopened_by_name",
            "submitted_at",
            "reopened_until",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "status",
            "created_by",
            "submitted_by",
            "submitted_at",
            "created_at",
            "updated_at",
        )

    def validate(self, attrs):
        instance = self.instance

        new_class = attrs.get(
            "sunday_school_class",
            instance.sunday_school_class if instance else None,
        )

        session_date = attrs.get(
            "date",
            instance.date if instance else None,
        )

        if instance and session_date != instance.date:
            raise serializers.ValidationError({
                "date": "An attendance session cannot be moved to another date."
            })

        if instance and new_class != instance.sunday_school_class:
            raise serializers.ValidationError({
                "class_id": "An attendance session cannot be moved to another class."
            })

        if new_class and not new_class.is_active and not instance:
            raise serializers.ValidationError({
                "class_id": "You cannot create attendance for an archived class."
            })

        if (
            new_class
            and not instance
            and not new_class.enrollments.filter(is_active=True).exists()
        ):
            raise serializers.ValidationError({
                "class_id": "You cannot create attendance for a class with no enrolled members."
            })

        if new_class and session_date:
            if not instance:
                local_now = lagos_now()
                if session_date != local_now.date() or session_date.weekday() != 6:
                    raise serializers.ValidationError({
                        "date": "Sunday School sessions can only be created for the current Sunday."
                    })
                if local_now.hour < 6:
                    raise serializers.ValidationError({
                        "date": "Sunday School attendance opens at 6:00 AM Nigeria time."
                    })

        return attrs

    def get_status(self, obj):
        return effective_session_status(obj)
