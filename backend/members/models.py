from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q


class Pastorate(models.Model):
    name = models.CharField(max_length=120, unique=True)
    description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("name",)

    def __str__(self):
        return self.name


class Department(models.Model):
    name = models.CharField(max_length=120, unique=True)
    description = models.TextField(blank=True)
    leader = models.CharField(max_length=255, blank=True)
    pastorate = models.ForeignKey(Pastorate, on_delete=models.PROTECT, null=True, blank=True, related_name="departments")

    class Meta:
        ordering = ("name",)

    def __str__(self):
        return self.name

class Category(models.Model):
    name = models.CharField(max_length=120, unique=True)
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="categories")
    class Meta:
        unique_together = ('name', 'department')
    
    def __str__(self):
        return self.name


class AdminAccount(models.Model):
    """An application account scoped to the records its administrator manages."""
    SUPER_ADMIN = "super_admin"
    CATEGORY_ADMIN = "category_admin"
    DEPARTMENT_ADMIN = "department_admin"
    MANAGING_DEPARTMENTS = "managing_departments"
    PASTORATE = "pastorate"
    SUNDAY_SCHOOL_TEACHER = "sunday_school_teacher"
    CATEGORY_CHOICES = (("Children", "Children"), ("Teenager", "Teenager"), ("Youth", "Youth"), ("Adult", "Adult"))
    ROLE_CHOICES = (
        (SUPER_ADMIN, "Super Admin"),
        (CATEGORY_ADMIN, "Category Admin"),
        (DEPARTMENT_ADMIN, "Departmental Admin"),
        (MANAGING_DEPARTMENTS, "Managing Departments"),
        (PASTORATE, "Pastorate"),
        (SUNDAY_SCHOOL_TEACHER, "Sunday School Teacher"),
    )
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="admin_account")
    role = models.CharField(max_length=32, choices=ROLE_CHOICES)
    has_sunday_school_teacher = models.BooleanField(default=False)
    category = models.CharField(max_length=32, choices=CATEGORY_CHOICES, null=True, blank=True)
    department = models.ForeignKey(Department, on_delete=models.PROTECT, null=True, blank=True, related_name="admins")
    departments = models.ManyToManyField(Department, blank=True, related_name="pastorate_admins")
    pastorate = models.ForeignKey(Pastorate, on_delete=models.PROTECT, null=True, blank=True, related_name="admins")
    must_set_password = models.BooleanField(default=False)
    profile_photo_url = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("role",), condition=Q(role="super_admin"), name="single_super_admin"),
            models.UniqueConstraint(fields=("department",), condition=Q(role="department_admin"), name="one_department_admin_per_department"),
            models.CheckConstraint(
                condition=(
                    Q(has_sunday_school_teacher=False)
                    | Q(role__in=("category_admin", "department_admin", "pastorate", "sunday_school_teacher"))
                ),
                name="valid_sunday_school_teacher_role",
            ),
        ]

    def clean(self):
        if self.has_sunday_school_teacher and self.role not in (
            self.CATEGORY_ADMIN,
            self.DEPARTMENT_ADMIN,
            self.PASTORATE,
            self.SUNDAY_SCHOOL_TEACHER,
        ):
            raise ValidationError(
                "Only Category, Departmental, or Pastorate Admins may also be Sunday School Teachers."
            )
        if self.role == self.SUPER_ADMIN and (self.department_id or self.category):
            raise ValidationError("A Super Admin cannot have a scope.")
        if self.role == self.CATEGORY_ADMIN and not self.category:
            raise ValidationError({"category": "A Category Admin must be assigned to one category."})
        if self.role == self.DEPARTMENT_ADMIN and not self.department_id:
            raise ValidationError({"department": "A Departmental Admin must be assigned to one department."})
        if self.role in (self.SUPER_ADMIN, self.MANAGING_DEPARTMENTS) and (self.department_id or self.category or self.pastorate_id):
            raise ValidationError("This admin role cannot have a single department or category scope.")
        if self.role == self.PASTORATE and (self.department_id or self.category or not self.pastorate_id):
            raise ValidationError("A Pastorate Admin must be assigned to one pastorate.")
        if self.role == self.SUNDAY_SCHOOL_TEACHER and (
            self.department_id or self.category or self.pastorate_id
        ):
            raise ValidationError(
                "A Sunday School Teacher cannot have a department, category, or pastorate scope."
            )


class Member(models.Model):
    """Church member fields match the frontend form (via the API serializer)."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="member_profile")
    first_name = models.CharField(max_length=128)
    last_name = models.CharField(max_length=128)
    gender = models.CharField(max_length=16, choices=(("Male", "Male"), ("Female", "Female")))
    date_of_birth = models.DateField()
    photo_url = models.TextField(blank=True)
    marital_status = models.CharField(max_length=64, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    category = models.CharField(max_length=32, choices=AdminAccount.CATEGORY_CHOICES)
    departments = models.ManyToManyField(Department, blank=True, related_name="members")
    status = models.CharField(max_length=32, blank=True)
    date_of_membership = models.DateField(null=True, blank=True)
    date_joined = models.DateField(null=True, blank=True)
    baptized = models.BooleanField(default=False)
    worker = models.BooleanField(default=False)
    cell_group = models.CharField(max_length=255, blank=True)
    service_unit = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("last_name", "first_name")

    def __str__(self):
        return f"{self.first_name} {self.last_name}"


class Announcement(models.Model):
    title = models.CharField(max_length=255)
    body = models.TextField()
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.CASCADE, related_name="announcements")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="announcements")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)


class DepartmentReport(models.Model):
    department = models.ForeignKey(Department, on_delete=models.CASCADE, related_name="reports")
    subject = models.CharField(max_length=255)
    body = models.TextField()
    submitted_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="department_reports")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)


class AttendanceRecord(models.Model):
    """One attendance summary for a church service or department gathering."""
    date = models.DateField()
    adults = models.PositiveIntegerField(default=0)
    youth = models.PositiveIntegerField(default=0)
    teenagers = models.PositiveIntegerField(default=0)
    children = models.PositiveIntegerField(default=0)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="attendance_records")
    department = models.ForeignKey(Department, on_delete=models.SET_NULL, null=True, blank=True, related_name="attendance_records")
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="attendance_records")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("date",)

class AttendanceSession(models.Model):
    SUNDAY = "sunday"
    TUESDAY = "tuesday"
    THURSDAY = "thursday"
    SPECIAL = "special"

    SERVICE_CHOICES = (
        (SUNDAY, "Sunday Service"),
        (TUESDAY, "Tuesday Bible Study"),
        (THURSDAY, "Thursday Prayer Meeting"),
        (SPECIAL, "Special Programme"),
    )

    NO_STAGE = "not_applicable"
    PRE_SERMON = "pre_sermon"
    POST_SERMON = "post_sermon"

    STAGE_CHOICES = (
        (NO_STAGE, "Not Applicable"),
        (PRE_SERMON, "Pre-Sermon"),
        (POST_SERMON, "Post-Sermon"),
    )

    DRAFT = "draft"
    SUBMITTED = "submitted"
    REOPENED = "reopened"

    STATUS_CHOICES = (
        (DRAFT, "Draft"),
        (SUBMITTED, "Submitted"),
        (REOPENED, "Reopened"),
    )

    date = models.DateField()
    service_type = models.CharField(max_length=20, choices=SERVICE_CHOICES)
    stage = models.CharField(
        max_length=20,
        choices=STAGE_CHOICES,
        default=NO_STAGE,
    )
    title = models.CharField(max_length=255, blank=True)
    notes = models.TextField(blank=True)

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default=DRAFT,
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_attendance_sessions",
    )
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="submitted_attendance_sessions",
    )
    reopened_until = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    submitted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-date", "service_type", "stage")
        constraints = [
            models.UniqueConstraint(
                fields=("date", "service_type", "stage", "title"),
                name="unique_attendance_session",
            ),
        ]

    def clean(self):
        if self.service_type == self.SUNDAY:
            if self.stage not in (self.PRE_SERMON, self.POST_SERMON):
                raise ValidationError(
                    "Sunday attendance must have a Pre-Sermon or Post-Sermon stage."
                )
            if self.title:
                raise ValidationError(
                    "Sunday sessions should not have a custom title."
                )
        elif self.stage != self.NO_STAGE:
            raise ValidationError(
                "Only Sunday services can have attendance stages."
            )

        if self.service_type == self.SPECIAL and not self.title.strip():
            raise ValidationError(
                {"title": "A special programme must have a title."}
            )

        if self.service_type != self.SPECIAL and self.title:
            raise ValidationError(
                {"title": "Only special programmes can have a custom title."}
            )

    def __str__(self):
        return f"{self.get_service_type_display()} - {self.date}"


class AttendanceEntry(models.Model):
    PRESENT = "present"
    ABSENT = "absent"

    STATUS_CHOICES = (
        (PRESENT, "Present"),
        (ABSENT, "Absent"),
    )

    session = models.ForeignKey(
        AttendanceSession,
        on_delete=models.CASCADE,
        related_name="entries",
    )
    member = models.ForeignKey(
        Member,
        on_delete=models.PROTECT,
        related_name="attendance_entries",
    )
    status = models.CharField(max_length=10, choices=STATUS_CHOICES)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_attendance_entries",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("member__last_name", "member__first_name")
        constraints = [
            models.UniqueConstraint(
                fields=("session", "member"),
                name="unique_member_attendance_per_session",
            ),
        ]

    def __str__(self):
        return f"{self.member} - {self.get_status_display()}"


class AttendanceGuest(models.Model):
    session = models.ForeignKey(
        AttendanceSession,
        on_delete=models.CASCADE,
        related_name="guests",
    )
    full_name = models.CharField(max_length=255)
    notes = models.CharField(max_length=255, blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_attendance_guests",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("full_name",)

    def __str__(self):
        return f"{self.full_name} - {self.session.date}"


class AttendanceAuditLog(models.Model):
    CREATED = "created"
    SUBMITTED = "submitted"
    REOPENED = "reopened"
    CORRECTED = "corrected"

    ACTION_CHOICES = (
        (CREATED, "Session Created"),
        (SUBMITTED, "Session Submitted"),
        (REOPENED, "Session Reopened"),
        (CORRECTED, "Attendance Corrected"),
    )

    session = models.ForeignKey(
        AttendanceSession,
        on_delete=models.CASCADE,
        related_name="audit_logs",
    )
    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="attendance_audit_logs",
    )
    action = models.CharField(max_length=20, choices=ACTION_CHOICES)
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"{self.get_action_display()} - {self.session}"


class AttendanceFollowUp(models.Model):
    member = models.ForeignKey(
        Member,
        on_delete=models.CASCADE,
        related_name="attendance_follow_ups",
    )
    trigger_date = models.DateField()
    contacted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="attendance_follow_ups",
    )
    contacted_at = models.DateTimeField()
    note = models.TextField(blank=True)
    next_follow_up_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-contacted_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("member", "trigger_date"),
                name="unique_member_attendance_follow_up_trigger",
            ),
        ]

    def __str__(self):
        return f"Attendance follow-up for {self.member} - {self.trigger_date}"


class ChurchEvent(models.Model):
    name = models.CharField(max_length=255)
    type = models.CharField(max_length=100)
    date = models.DateField()
    time = models.CharField(max_length=80, blank=True)
    location = models.CharField(max_length=255, blank=True)
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.CASCADE, related_name="events")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="events")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("date", "time", "name")


class ApprovalRequest(models.Model):
    EDIT = "edit"
    DELETE = "delete"
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    member = models.ForeignKey(Member, null=True, on_delete=models.SET_NULL, related_name="approval_requests")
    pastorate = models.ForeignKey(Pastorate, null=True, blank=True, on_delete=models.PROTECT, related_name="approval_requests")
    type = models.CharField(max_length=16, choices=((EDIT, "Edit"), (DELETE, "Delete")))
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="approval_requests")
    changes = models.JSONField(default=dict, blank=True)
    reason = models.TextField(blank=True)
    rejection_reason = models.TextField(blank=True)
    status = models.CharField(max_length=16, choices=((PENDING, "Pending"), (APPROVED, "Approved"), (REJECTED, "Rejected")), default=PENDING)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="reviewed_approval_requests")
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)


class PasswordResetToken(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="password_reset_tokens")
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)


class ActivityLog(models.Model):
    description = models.CharField(max_length=500)
    admin = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="activity_logs")
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.SET_NULL, related_name="activity_logs")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)


class Notification(models.Model):
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    title = models.CharField(max_length=200)
    message = models.TextField()
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

class SundaySchoolClass(models.Model):
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("name", "id")

    def __str__(self):
        return self.name


class SundaySchoolClassTeacher(models.Model):
    sunday_school_class = models.ForeignKey(
        SundaySchoolClass,
        on_delete=models.CASCADE,
        related_name="teacher_assignments",
    )
    teacher = models.ForeignKey(
        AdminAccount,
        on_delete=models.CASCADE,
        related_name="sunday_school_assignments",
    )
    assigned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("sunday_school_class", "teacher"),
                name="unique_sunday_school_class_teacher",
            ),
            models.UniqueConstraint(
                fields=("sunday_school_class",),
                name="one_teacher_per_sunday_school_class",
            ),
            models.UniqueConstraint(
                fields=("teacher",),
                name="one_class_per_sunday_school_teacher",
            ),
        ]
        ordering = ("sunday_school_class__name",)

    def clean(self):
        if self.teacher_id and not (
            self.teacher.role == AdminAccount.SUNDAY_SCHOOL_TEACHER
            or self.teacher.has_sunday_school_teacher
        ):
            raise ValidationError(
                "Only Sunday School Teacher accounts can be assigned to a class."
            )

    def __str__(self):
        return f"{self.teacher.user.get_full_name()} - {self.sunday_school_class.name}"


class SundaySchoolEnrollment(models.Model):
    member = models.ForeignKey(
        Member,
        on_delete=models.PROTECT,
        related_name="sunday_school_enrollments",
    )
    sunday_school_class = models.ForeignKey(
        SundaySchoolClass,
        on_delete=models.PROTECT,
        related_name="enrollments",
    )
    enrolled_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("member",),
                condition=Q(is_active=True),
                name="one_active_sunday_school_class_per_member",
            ),
        ]
        ordering = ("-enrolled_at",)

    def __str__(self):
        return f"{self.member} - {self.sunday_school_class.name}"

class SundaySchoolSession(models.Model):
    OPEN = "open"
    SUBMITTED = "submitted"
    REOPENED = "reopened"
    LOCKED = "locked"

    STATUS_CHOICES = (
        (OPEN, "Open"),
        (SUBMITTED, "Submitted"),
        (REOPENED, "Reopened"),
        (LOCKED, "Locked"),
    )

    sunday_school_class = models.ForeignKey(
        SundaySchoolClass,
        on_delete=models.PROTECT,
        related_name="attendance_sessions",
    )
    date = models.DateField()
    status = models.CharField(
        max_length=16,
        choices=STATUS_CHOICES,
        default=OPEN,
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sunday_school_sessions_created",
    )
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="sunday_school_sessions_submitted",
    )
    submitted_at = models.DateTimeField(null=True, blank=True)
    reopened_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="sunday_school_sessions_reopened",
    )
    reopened_until = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("sunday_school_class", "date"),
                name="unique_sunday_school_class_session_date",
            ),
        ]
        ordering = ("-date", "sunday_school_class__name")

    def __str__(self):
        return f"{self.sunday_school_class.name} - {self.date}"

class SundaySchoolAttendanceEntry(models.Model):
    PRESENT = "present"
    ABSENT = "absent"

    STATUS_CHOICES = (
        (PRESENT, "Present"),
        (ABSENT, "Absent"),
    )

    session = models.ForeignKey(
        SundaySchoolSession,
        on_delete=models.CASCADE,
        related_name="attendance_entries",
    )
    member = models.ForeignKey(
        Member,
        on_delete=models.PROTECT,
        related_name="sunday_school_attendance_entries",
    )
    status = models.CharField(max_length=10, choices=STATUS_CHOICES)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sunday_school_attendance_entries_recorded",
    )
    recorded_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("session", "member"),
                name="unique_sunday_school_attendance_per_member",
            ),
        ]
        ordering = ("member__first_name", "member__last_name")

    def __str__(self):
        return f"{self.member} - {self.session.date} - {self.status}"

class SundaySchoolGuest(models.Model):
    session = models.ForeignKey(
        SundaySchoolSession,
        on_delete=models.CASCADE,
        related_name="guests",
    )
    name = models.CharField(max_length=150)
    gender = models.CharField(
        max_length=16,
        choices=(("Male", "Male"), ("Female", "Female")),
        blank=True,
    )
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sunday_school_guests_recorded",
    )
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("name", "id")

    def __str__(self):
        return f"{self.name} - {self.session.date}"
