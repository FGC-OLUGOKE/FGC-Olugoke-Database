
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  LogOut,
  RefreshCw,
  Users,
  Plus,
  Pencil,
  Archive,
  UserPlus,
  UserMinus,
  GraduationCap,
  ChevronDown,
  ChevronUp,
  X,
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../../components/ui/ToastProvider";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import { isSundaySchoolTeacher, isSuperAdmin } from "../../lib/permissions";
import {
  createSundaySchoolSession,
  getSundaySchoolClasses,
  getSundaySchoolSessions,
  createSundaySchoolClass,
  updateSundaySchoolClass,
  archiveSundaySchoolClass,
  getSundaySchoolClassRoster,
  assignSundaySchoolTeacher,
  removeSundaySchoolTeacher,
  enrollMemberInSundaySchool,
} from "./api";

import {
  getUsers,
  createAdminAccount,
  updateAdminAccount,
  removeAdminAccount,
} from "../auth/api";

import { getMembers, promoteMemberToAdmin } from "../members/api";

function toList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
}

function getLagosDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function getNextSunday() {
  const date = new Date(`${getLagosDate()}T12:00:00Z`);
  const daysUntilSunday = (7 - date.getUTCDay()) % 7;

  date.setUTCDate(date.getUTCDate() + daysUntilSunday);

  return date.toISOString().slice(0, 10);
}

function formatDate(value) {
  if (!value) return "Date unavailable";

  return new Date(`${value}T12:00:00Z`).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}

function getStatusLabel(status) {
  if (status === "submitted") return "Submitted";
  if (status === "reopened") return "Reopened";
  return "Open";
}

function StatusBadge({ status }) {
  const styles = {
    submitted: "bg-green-50 text-green-700",
    reopened: "bg-purple-50 text-purple-700",
    open: "bg-amber-50 text-amber-700",
  };

  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-medium ${
        styles[status] || styles.open
      }`}
    >
      {getStatusLabel(status)}
    </span>
  );
}

function memberName(member) {
  const firstName = member?.first_name ?? member?.firstName;
  const lastName = member?.last_name ?? member?.lastName;

  return [firstName, lastName].filter(Boolean).join(" ") || "Unnamed member";
}

function teacherId(teacher) {
  return teacher?.user_id ?? teacher?.id;
}

export default function SundaySchoolPage() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const isTeacher = isSundaySchoolTeacher(user);
  const isAdmin = isSuperAdmin(user);

  const [classes, setClasses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadingClassId, setLoadingClassId] = useState(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [classFormOpen, setClassFormOpen] = useState(false);
  const [className, setClassName] = useState("");
  const [classDescription, setClassDescription] = useState("");
  const [savingClass, setSavingClass] = useState(false);

  const [teacherName, setTeacherName] = useState("");
  const [teacherEmail, setTeacherEmail] = useState("");
  const [teacherFormOpen, setTeacherFormOpen] = useState(false);
  const [creatingTeacher, setCreatingTeacher] = useState(false);
  const [selectedTeacherMemberIds, setSelectedTeacherMemberIds] = useState([]);
  const [promotingTeacherMembers, setPromotingTeacherMembers] = useState(false);

  const [selectedTeachers, setSelectedTeachers] = useState({});
  const [selectedMembers, setSelectedMembers] = useState({});

  const [confirmDialog, setConfirmDialog] = useState(null);
  const [editingClass, setEditingClass] = useState(null);
  const [editClassName, setEditClassName] = useState("");
  const [editClassDescription, setEditClassDescription] = useState("");
  const [expandedClassId, setExpandedClassId] = useState(null);
  const [classRosters, setClassRosters] = useState({});
  const [rosterLoadingId, setRosterLoadingId] = useState(null);
  const [actionLoading, setActionLoading] = useState("");
  const [teacherActionLoading, setTeacherActionLoading] = useState("");

  const attendanceDate = useMemo(() => getNextSunday(), []);

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);

    try {
      const requests = [
        getSundaySchoolClasses(),
        getSundaySchoolSessions(),
      ];

      if (isAdmin) {
        requests.push(getUsers(), getMembers());
      }

      const results = await Promise.all(requests);

      setClasses(toList(results[0]));
      setSessions(toList(results[1]));

      if (isAdmin) {
        setTeachers(
          toList(results[2]).filter(
            (account) => account.role === "sunday_school_teacher",
          ),
        );
        setMembers(toList(results[3]));
      }
    } catch (error) {
      toast.error(
        error.message || "Sunday School information could not be loaded.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, toast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function openAttendance(classItem) {
    if (loadingClassId || classItem.is_active === false) return;

    setLoadingClassId(classItem.id);

    try {
      const existingSession = sessions.find(
        (session) =>
          String(session.class_id) === String(classItem.id) &&
          session.date === attendanceDate,
      );

      let session = existingSession;

      if (!session) {
        session = await createSundaySchoolSession(
          classItem.id,
          attendanceDate,
        );

        setSessions((current) => [session, ...current]);
      }

      navigate(`/sunday-school/sessions/${session.id}`);
    } catch (error) {
      toast.error(
        error.message || "The attendance session could not be opened.",
      );
    } finally {
      setLoadingClassId(null);
    }
  }

  async function handleLogout() {
    if (isLoggingOut) return;

    setIsLoggingOut(true);

    try {
      await logout();
      navigate("/", { replace: true });
    } catch {
      toast.error("Logout failed. Please try again.");
      setIsLoggingOut(false);
    }
  }

  async function handleCreateClass(event) {
    event.preventDefault();

    if (!className.trim()) {
      toast.error("Enter a class name.");
      return;
    }

    setSavingClass(true);

    try {
      await createSundaySchoolClass({
        name: className.trim(),
        description: classDescription.trim(),
      });

      toast.success("Sunday School class created.");
      setClassName("");
      setClassDescription("");
      setClassFormOpen(false);
      await loadDashboard();
    } catch (error) {
      toast.error(error.message || "Could not create the class.");
    } finally {
      setSavingClass(false);
    }
  }

  async function handleCreateTeacher(event) {
    event.preventDefault();

    if (!teacherName.trim() || !teacherEmail.trim()) {
      toast.error("Enter the teacher's name and email address.");
      return;
    }

    setCreatingTeacher(true);

    try {
      await createAdminAccount({
        name: teacherName.trim(),
        email: teacherEmail.trim(),
        role: "sunday_school_teacher",
      });

      toast.success(
        "Teacher account created. The temporary password will be sent by email.",
      );

      setTeacherName("");
      setTeacherEmail("");
      setTeacherFormOpen(false);
      await loadDashboard();
    } catch (error) {
      toast.error(error.message || "Could not create the teacher account.");
    } finally {
      setCreatingTeacher(false);
    }
  }

  async function handlePromoteMemberToTeacher(event) {
    event.preventDefault();

    const selectedIds = selectedTeacherMemberIds.map(Number);
    const selectedMembersList = members.filter(
      (member) => selectedIds.includes(Number(member.id))
    );

    if (selectedMembersList.length === 0) {
      toast.error("Select at least one member.");
      return;
    }

    const eligibleMembers = selectedMembersList.filter(
      (member) => !member.isAdmin && member.email?.trim()
    );

    if (eligibleMembers.length === 0) {
      toast.error("No selected members are eligible for promotion. Members need an email and must not already have an admin account.");
      return;
    }

    setPromotingTeacherMembers(true);
    let successful = 0;
    const failed = [];

    try {
      for (const member of eligibleMembers) {
        try {
          await promoteMemberToAdmin({
            member_id: member.id,
            role: "sunday_school_teacher",
          });
          successful++;
        } catch (error) {
          failed.push(`${memberName(member)}: ${error.message || "Failed"}`);
        }
      }

      setSelectedTeacherMemberIds([]);
      await loadDashboard();

      if (successful > 0) {
        toast.success(`${successful} member(s) promoted to Sunday School Teacher.`);
      }

      if (failed.length > 0) {
        toast.error(`${failed.length} promotion(s) failed: ${failed.join("; ")}`);
      }
    } finally {
      setPromotingTeacherMembers(false);
    }
  }

    async function handleTeacherStatusChange(teacher, shouldActivate) {
    if (!teacher.id) {
      toast.error("Teacher account ID is unavailable.");
      return;
    }

    if (!shouldActivate) {
      setConfirmDialog({
        title: "Suspend teacher account?",
        description: `Suspend ${teacher.name}'s account? They will no longer be able to log in, but their Member record and attendance history will remain.`,
        confirmLabel: "Suspend account",
        loadingLabel: "Suspending...",
        onConfirm: async () => {
          setActionLoading(`teacher-${teacher.id}`);

          try {
            await updateAdminAccount(teacher.id, { isActive: false });
            setConfirmDialog(null);
            toast.success("Teacher account suspended.");
            await loadDashboard();
          } catch (error) {
            toast.error(error.message || "Could not suspend teacher account.");
          } finally {
            setActionLoading("");
          }
        },
      });

      return;
    }

    setTeacherActionLoading(String(teacher.id));

    try {
      await updateAdminAccount(teacher.id, { isActive: true });
      toast.success("Teacher account reactivated.");
      await loadDashboard();
    } catch (error) {
      toast.error(error.message || "Could not reactivate teacher account.");
    } finally {
      setTeacherActionLoading("");
    }
  }

  function handleDeleteTeacher(teacher) {
    setConfirmDialog({
      title: "Delete teacher account?",
      description: `Delete ${teacher.name}'s Sunday School teacher account? Their church Member record and attendance history will be preserved. This action cannot be undone.`,
      confirmLabel: "Delete account",
      loadingLabel: "Deleting...",
      onConfirm: async () => {
        setActionLoading(`teacher-${teacher.id}`);

        try {
          await removeAdminAccount(teacher.id);
          setConfirmDialog(null);
          toast.success("Teacher account deleted. Member records were preserved.");
          await loadDashboard();
        } catch (error) {
          toast.error(error.message || "Could not delete teacher account.");
        } finally {
          setActionLoading("");
        }
      },
    });
  }

  async function handleArchiveClass(classItem) {
    setConfirmDialog({
      title: "Archive Sunday School class?",
      description: `Archive "${classItem.name}"? Its attendance history and records will be preserved.`,
      confirmLabel: "Archive class",
      loadingLabel: "Archiving...",
      onConfirm: async () => {
        setActionLoading(`archive-${classItem.id}`);
        try {
          await archiveSundaySchoolClass(classItem.id);
          toast.success("Class archived.");
          setConfirmDialog(null);
          await loadDashboard();
        } catch (error) {
          toast.error(error.message || "Could not archive this class.");
        } finally {
          setActionLoading("");
        }
      },
    });
  }

  async function handleRestoreClass(classItem) {
    setActionLoading(`restore-${classItem.id}`);
    try {
      await updateSundaySchoolClass(classItem.id, { is_active: true });
      toast.success("Class restored.");
      await loadDashboard();
    } catch (error) {
      toast.error(error.message || "Could not restore this class.");
    } finally {
      setActionLoading("");
    }
  }

  function handleEditClass(classItem) {
    setEditingClass(classItem);
    setEditClassName(classItem.name || "");
    setEditClassDescription(classItem.description || "");
  }

  async function handleSaveClassEdit(event) {
    event.preventDefault();

    if (!editingClass || !editClassName.trim()) {
      toast.error("Class name cannot be empty.");
      return;
    }

    setActionLoading(`edit-${editingClass.id}`);

    try {
      await updateSundaySchoolClass(editingClass.id, {
        name: editClassName.trim(),
        description: editClassDescription.trim(),
      });

      toast.success("Class updated.");
      setEditingClass(null);
      await loadDashboard();
    } catch (error) {
      toast.error(error.message || "Could not update the class.");
    } finally {
      setActionLoading("");
    }
  }

  async function handleAssignTeacher(classItem) {
    const selectedId = selectedTeachers[classItem.id];

    if (!selectedId) {
      toast.error("Select a teacher first.");
      return;
    }

    setActionLoading(`teacher-${classItem.id}`);

    try {
      await assignSundaySchoolTeacher(classItem.id, Number(selectedId));
      toast.success("Teacher assigned to class.");

      setSelectedTeachers((current) => ({
        ...current,
        [classItem.id]: "",
      }));

      await loadDashboard();
    } catch (error) {
      toast.error(error.message || "Could not assign this teacher.");
    } finally {
      setActionLoading("");
    }
  }

  async function handleRemoveTeacher(classItem, teacher) {
    const id = teacherId(teacher);

    if (!id) {
      toast.error("Teacher ID is unavailable.");
      return;
    }

    setActionLoading(`remove-teacher-${classItem.id}`);

    try {
      await removeSundaySchoolTeacher(classItem.id, id);
      toast.success("Teacher removed from class.");
      await loadDashboard();
    } catch (error) {
      toast.error(error.message || "Could not remove this teacher.");
    } finally {
      setActionLoading("");
    }
  }

  async function handleEnrollment(classItem) {
    const memberIds = selectedMembers[classItem.id] || [];

    if (memberIds.length === 0) {
      toast.error("Select at least one member.");
      return;
    }

    setActionLoading(`member-${classItem.id}`);
    let successful = 0;
    const failed = [];

    try {
      for (const memberId of memberIds) {
        try {
          await enrollMemberInSundaySchool(classItem.id, Number(memberId));
          successful++;
        } catch (error) {
          failed.push(error.message || `Member ${memberId} failed`);
        }
      }

      setSelectedMembers((current) => ({
        ...current,
        [classItem.id]: [],
      }));

      if (expandedClassId === classItem.id) {
        const roster = await getSundaySchoolClassRoster(classItem.id);
        setClassRosters((current) => ({
          ...current,
          [classItem.id]: toList(roster),
        }));
      }

      await loadDashboard();

      if (successful > 0) {
        toast.success(`${successful} member(s) enrolled in ${classItem.name}.`);
      }

      if (failed.length > 0) {
        toast.error(`${failed.length} enrollment(s) failed: ${failed.join("; ")}`);
      }
    } finally {
      setActionLoading("");
    }
  }
  async function toggleRoster(classItem) {
    if (expandedClassId === classItem.id) {
      setExpandedClassId(null);
      return;
    }

    setExpandedClassId(classItem.id);

    if (classRosters[classItem.id]) return;

    setRosterLoadingId(classItem.id);

    try {
      const roster = await getSundaySchoolClassRoster(classItem.id);

      setClassRosters((current) => ({
        ...current,
        [classItem.id]: toList(roster),
      }));
    } catch (error) {
      toast.error(error.message || "Could not load the class roster.");
    } finally {
      setRosterLoadingId(null);
    }
  }

  const recentSessions = [...sessions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-[#154d78]" />
            <h1 className="text-2xl font-semibold text-gray-900">
              Sunday School
            </h1>
          </div>

          <p className="mt-1 text-sm text-gray-500">
            {isTeacher
              ? `Welcome, ${user?.name || "Teacher"}. Manage your assigned classes and attendance.`
              : "Manage Sunday School classes, teachers, members and attendance."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            disabled={isLoading}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>

          {isTeacher && (
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" />
              {isLoggingOut ? "Logging out..." : "Logout"}
            </button>
          )}
        </div>
      </header>

      <section className="rounded-2xl bg-[#154d78] p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-white/75">
              Attendance date Â· Nigeria time
            </p>
            <h2 className="mt-1 text-xl font-semibold">
              {formatDate(attendanceDate)}
            </h2>
            <p className="mt-2 text-sm text-white/80">
              Select a class to open its attendance session.
            </p>
          </div>

          <CalendarDays className="h-10 w-10 text-white/80" />
        </div>
      </section>

      {isAdmin && (
        <section className="space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              Sunday School Management
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Set up classes, create teacher accounts and manage member
              assignments.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-[#154d78]/10 p-2 text-[#154d78]">
                  <BookOpen className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900">
                    Class management
                  </h3>
                  <p className="text-sm text-gray-500">
                    Create and maintain classes.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setClassFormOpen((value) => !value)}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60]"
              >
                <Plus className="h-4 w-4" />
                {classFormOpen ? "Close form" : "Create class"}
              </button>

              {classFormOpen && (
                <form onSubmit={handleCreateClass} className="mt-4 space-y-3">
                  <input
                    value={className}
                    onChange={(event) => setClassName(event.target.value)}
                    placeholder="Class name"
                    required
                    className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#154d78]"
                  />

                  <textarea
                    value={classDescription}
                    onChange={(event) =>
                      setClassDescription(event.target.value)
                    }
                    placeholder="Class description (optional)"
                    rows={3}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#154d78]"
                  />

                  <button
                    type="submit"
                    disabled={savingClass}
                    className="w-full rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60] disabled:opacity-50"
                  >
                    {savingClass ? "Creating..." : "Save class"}
                  </button>
                </form>
              )}
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-[#4a2969]/10 p-2 text-[#4a2969]">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900">
                    Teacher accounts
                  </h3>
                  <p className="text-sm text-gray-500">
                    Create individual Sunday School teacher logins.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setTeacherFormOpen((value) => !value)}
                className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#4a2969] px-4 py-2.5 text-sm font-semibold text-[#4a2969] hover:bg-[#4a2969]/5"
              >
                <UserPlus className="h-4 w-4" />
                {teacherFormOpen ? "Close form" : "Create teacher"}
              </button>

     {teacherFormOpen && (
                <div className="mt-4 space-y-5">
                    <form
  onSubmit={handlePromoteMemberToTeacher}
  className="space-y-3"
>
  <div>
    <h4 className="text-sm font-semibold text-gray-800">
      Promote existing members
    </h4>
    <p className="mt-1 text-xs text-gray-500">
      Select one or more registered church members to make them Sunday School teachers.
    </p>
  </div>

  <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-gray-200 p-3">
    {members.filter((member) => !member.isAdmin && member.email?.trim()).length === 0 ? (
      <p className="text-sm text-gray-500">
        No eligible members found. Members need an email address and must not already have an admin account.
      </p>
    ) : (
      members
        .filter((member) => !member.isAdmin && member.email?.trim())
        .map((member) => (
          <label
            key={member.id}
            className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-gray-50"
          >
            <input
              type="checkbox"
              checked={selectedTeacherMemberIds.includes(String(member.id))}
              onChange={(event) => {
                setSelectedTeacherMemberIds((current) =>
                  event.target.checked
                    ? [...current, String(member.id)]
                    : current.filter((id) => id !== String(member.id))
                );
              }}
              className="h-4 w-4 accent-[#4a2969]"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-gray-800">
                {memberName(member)}
              </span>
              <span className="block text-xs text-gray-500">
                {member.email}
                {(member.membership_id ?? member.membershipId)
                  ? ` · ${member.membership_id ?? member.membershipId}`
                  : ""}
              </span>
            </span>
          </label>
        ))
    )}
  </div>

  <p className="text-xs text-gray-500">
    {selectedTeacherMemberIds.length} member(s) selected.
  </p>

  <button
    type="submit"
    disabled={selectedTeacherMemberIds.length === 0 || promotingTeacherMembers}
    className="w-full rounded-lg bg-[#4a2969] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#392052] disabled:opacity-50"
  >
    {promotingTeacherMembers
      ? "Promoting members..."
      : `Promote ${selectedTeacherMemberIds.length || ""} selected member(s)`}
  </button>
</form>
<div className="flex items-center gap-3">
                    <div className="h-px flex-1 bg-gray-200" />
                    <span className="text-xs font-medium text-gray-400">
                        OR
                    </span>
                    <div className="h-px flex-1 bg-gray-200" />
                    </div>

                    <form onSubmit={handleCreateTeacher} className="space-y-3">
                    <div>
                        <h4 className="text-sm font-semibold text-gray-800">
                        Create a new teacher account
                        </h4>
                        <p className="mt-1 text-xs text-gray-500">
                        Use this for someone who is not yet registered as a church member.
                        </p>
                    </div>

                    <input
                        value={teacherName}
                        onChange={(event) => setTeacherName(event.target.value)}
                        placeholder="Teacher's full name"
                        required
                        className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#154d78]"
                    />

                    <input
                        type="email"
                        value={teacherEmail}
                        onChange={(event) => setTeacherEmail(event.target.value)}
                        placeholder="Teacher's email address"
                        required
                        className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#154d78]"
                    />

                    <p className="text-xs text-gray-500">
                        The account will receive a temporary password by email.
                    </p>

                    <button
                        type="submit"
                        disabled={creatingTeacher}
                        className="w-full rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60] disabled:opacity-50"
                    >
                        {creatingTeacher ? "Creating..." : "Create teacher account"}
                    </button>
                    </form>
                </div>
                )}
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-gray-900">
                Registered Sunday School teachers
              </h3>
              <span className="text-sm text-gray-500">
                {teachers.length} {teachers.length === 1 ? "teacher" : "teachers"}
              </span>
            </div>

            {teachers.length === 0 ? (
              <p className="mt-3 text-sm text-gray-500">
                No Sunday School teacher accounts have been created yet.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-gray-100">
               {teachers.map((teacher) => {
  const isActive = teacher.isActive !== false;

  return (
    <div
      key={teacher.id}
      className="flex flex-wrap items-center justify-between gap-3 py-3"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-gray-900">
          {teacher.name}
        </p>
        <p className="text-xs text-gray-500">
          {teacher.email}
        </p>

        <span
          className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
            isActive
              ? "bg-green-50 text-green-700"
              : "bg-red-50 text-[#9e263b]"
          }`}
        >
          {isActive ? "Active" : "Suspended"}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isActive ? (
          <button
            type="button"
            onClick={() => handleTeacherStatusChange(teacher, false)}
            disabled={Boolean(actionLoading) || Boolean(teacherActionLoading)}
            className="rounded-lg border border-amber-200 px-3 py-2 text-xs font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50"
          >
            Suspend
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleTeacherStatusChange(teacher, true)}
            disabled={Boolean(actionLoading) || Boolean(teacherActionLoading)}
            className="rounded-lg border border-[#154d78]/20 px-3 py-2 text-xs font-medium text-[#154d78] hover:bg-blue-50 disabled:opacity-50"
          >
            {teacherActionLoading === String(teacher.id)
              ? "Reactivating..."
              : "Reactivate"}
          </button>
        )}

        <button
          type="button"
          onClick={() => handleDeleteTeacher(teacher)}
          disabled={Boolean(actionLoading) || Boolean(teacherActionLoading)}
          className="rounded-lg border border-red-100 px-3 py-2 text-xs font-medium text-[#9e263b] hover:bg-red-50 disabled:opacity-50"
        >
          Delete
        </button>
      </div>
    </div>
  );
})}
              </div>
            )}
          </div>
        </section>
      )}

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              {isTeacher ? "My Assigned Classes" : "Sunday School Classes"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {isAdmin
                ? "Manage class assignments and open attendance."
                : "Select a class to record attendance."}
            </p>
          </div>

          <span className="text-sm text-gray-500">
            {classes.length} {classes.length === 1 ? "class" : "classes"}
          </span>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
            Loading classes...
          </div>
        ) : classes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
            <Users className="mx-auto h-9 w-9 text-gray-400" />
            <h3 className="mt-3 font-semibold text-gray-900">
              No classes assigned
            </h3>
            <p className="mt-1 text-sm text-gray-500">
              {isTeacher
                ? "Contact the Super Admin to be assigned to a Sunday School class."
                : "Create a Sunday School class above to get started."}
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {classes.map((classItem) => {
              const existingSession = sessions.find(
                (session) =>
                  String(session.class_id) === String(classItem.id) &&
                  session.date === attendanceDate,
              );

              const assignedTeacherIds = (classItem.teachers || []).map(
                (teacher) => String(teacherId(teacher)),
              );

              const availableTeachers = teachers.filter(
                (teacher) =>
                  !assignedTeacherIds.includes(String(teacher.id)),
              );

              const isExpanded = expandedClassId === classItem.id;
              const roster = classRosters[classItem.id] || [];

              return (
                <article
                  key={classItem.id}
                  className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#154d78]/10 text-[#154d78]">
                      <BookOpen className="h-5 w-5" />
                    </div>

                    {classItem.is_active === false ? (
                      <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-500">
                        Archived
                      </span>
                    ) : (
                      <span className="rounded-full bg-green-50 px-3 py-1 text-xs font-medium text-green-700">
                        Active
                      </span>
                    )}
                  </div>

                  <h3 className="mt-4 text-lg font-semibold text-gray-900">
                    {classItem.name}
                  </h3>

                  {classItem.description && (
                    <p className="mt-1 line-clamp-2 text-sm text-gray-500">
                      {classItem.description}
                    </p>
                  )}

                  <div className="mt-4 flex items-center gap-2 text-sm text-gray-500">
                    <Users className="h-4 w-4" />
                    {classItem.active_member_count ?? 0} enrolled members
                  </div>

                  <div className="mt-3 space-y-1">
                    {(classItem.teachers || []).length === 0 ? (
                      <p className="text-xs text-gray-400">
                        No teachers assigned.
                      </p>
                    ) : (
                      classItem.teachers.map((teacher) => (
                        <div
                          key={teacherId(teacher)}
                          className="flex items-center justify-between gap-2 text-xs text-gray-600"
                        >
                          <span>{teacher.name}</span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveTeacher(classItem, teacher)
                              }
                              disabled={Boolean(actionLoading)}
                              title="Remove teacher"
                              className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-[#9e263b] disabled:opacity-40"
                            >
                              <UserMinus className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {existingSession && (
                    <div className="mt-3">
                      <StatusBadge status={existingSession.status} />
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => openAttendance(classItem)}
                    disabled={
                      Boolean(loadingClassId) || classItem.is_active === false
                    }
                    className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#154d78] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#103d60] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ClipboardCheck className="h-4 w-4" />
                    {loadingClassId === classItem.id
                      ? "Opening..."
                      : existingSession
                        ? "Continue attendance"
                        : "Start attendance"}
                  </button>

                  {isAdmin && (
                    <div className="mt-3 space-y-3 border-t border-gray-100 pt-3">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditClass(classItem)}
                          disabled={Boolean(actionLoading)}
                          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>

                        {classItem.is_active !== false ? (
                          <button
                            type="button"
                            onClick={() => handleArchiveClass(classItem)}
                            disabled={Boolean(actionLoading)}
                            className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-red-100 px-3 py-2 text-xs font-medium text-[#9e263b] hover:bg-red-50 disabled:opacity-50"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            {actionLoading === `archive-${classItem.id}`
                              ? "Archiving..."
                              : "Archive"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRestoreClass(classItem)}
                            disabled={Boolean(actionLoading)}
                            className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-[#154d78]/20 px-3 py-2 text-xs font-medium text-[#154d78] hover:bg-blue-50 disabled:opacity-50"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            {actionLoading === `restore-${classItem.id}`
                              ? "Restoring..."
                              : "Restore"}
                          </button>
                        )}
                      </div>

                      {classItem.is_active !== false && (
                        <>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-gray-600">
                              Assign teacher
                            </label>
                            <div className="flex gap-2">
                              <select
                                value={selectedTeachers[classItem.id] || ""}
                                onChange={(event) =>
                                  setSelectedTeachers((current) => ({
                                    ...current,
                                    [classItem.id]: event.target.value,
                                  }))
                                }
                                className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2 py-2 text-xs outline-none focus:border-[#154d78]"
                              >
                                <option value="">Select teacher</option>
                                {availableTeachers.map((teacher) => (
                                  <option key={teacher.id} value={teacher.id}>
                                    {teacher.name}
                                  </option>
                                ))}
                              </select>

                              <button
                                type="button"
                                onClick={() => handleAssignTeacher(classItem)}
                                disabled={
                                  !selectedTeachers[classItem.id] ||
                                  Boolean(actionLoading)
                                }
                                className="rounded-lg bg-[#4a2969] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
                              >
                                Assign
                              </button>
                            </div>
                          </div>

                          <div>
  <label className="mb-1 block text-xs font-medium text-gray-600">
    Enroll members
  </label>

  <select
    multiple
    value={selectedMembers[classItem.id] || []}
    onChange={(event) =>
      setSelectedMembers((current) => ({
        ...current,
        [classItem.id]: Array.from(
          event.target.selectedOptions,
          (option) => option.value
        ),
      }))
    }
    className="h-40 w-full rounded-lg border border-gray-200 bg-white px-2 py-2 text-xs outline-none focus:border-[#154d78]"
  >
    {members
      .filter(
        (member) =>
          !member.isAdmin &&
          !classes.some(
            (existingClass) =>
              existingClass.is_active !== false &&
              (existingClass.active_member_ids || []).some(
                (id) => String(id) === String(member.id)
              )
          )
      )
      .map((member) => (
        <option key={member.id} value={String(member.id)}>
          {memberName(member)}
          {(member.membership_id ?? member.membershipId)
            ? ` (${member.membership_id ?? member.membershipId})`
            : ""}
        </option>
      ))}
  </select>

  <p className="mt-1 text-xs text-gray-500">
    Hold Ctrl (Windows) while clicking to select multiple members.
  </p>

  <button
    type="button"
    onClick={() => handleEnrollment(classItem)}
    disabled={
      !(selectedMembers[classItem.id] || []).length ||
      Boolean(actionLoading)
    }
    className="mt-2 w-full rounded-lg bg-[#154d78] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
  >
    {actionLoading === `member-${classItem.id}`
      ? "Enrolling..."
      : `Enroll ${(selectedMembers[classItem.id] || []).length || ""} selected member(s)`}
  </button>
</div>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleRoster(classItem)}
                        className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                      >
                        <span>View enrolled members</span>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>

                      {isExpanded && (
                        <div className="rounded-lg bg-gray-50 p-3">
                          {rosterLoadingId === classItem.id ? (
                            <p className="text-xs text-gray-500">
                              Loading roster...
                            </p>
                          ) : roster.length === 0 ? (
                            <p className="text-xs text-gray-500">
                              No members enrolled in this class.
                            </p>
                          ) : (
                            <div className="max-h-52 space-y-2 overflow-y-auto">
                              {roster.map((enrollment) => (
                                <div
                                  key={enrollment.id}
                                  className="flex items-center justify-between gap-2"
                                >
                                  <div>
                                    <p className="text-xs font-medium text-gray-800">
                                      {memberName(enrollment.member)}
                                    </p>
                                    <p className="text-[11px] text-gray-500">
                                      {enrollment.member?.membershipId ||
                                        enrollment.member?.membership_id ||
                                        "No membership ID"}
                                    </p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">
            Recent Attendance Sessions
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            Previous attendance records for your accessible classes.
          </p>
        </div>

        {!isLoading && recentSessions.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
            No attendance sessions have been recorded yet.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            {recentSessions.map((session) => (
              <button
                key={session.id}
                type="button"
                onClick={() =>
                  navigate(`/sunday-school/sessions/${session.id}`)
                }
                className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 text-left last:border-b-0 hover:bg-gray-50"
              >
                <div>
                  <p className="font-medium text-gray-900">
                    {session.class_name}
                  </p>
                  <p className="mt-1 text-sm text-gray-500">
                    {formatDate(session.date)}
                  </p>
                </div>

                <StatusBadge status={session.status} />
              </button>
            ))}
          </div>
        )}
           </section>

      {editingClass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={handleSaveClassEdit}
            className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-gray-900">
              Edit Sunday School class
            </h3>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                Class name
              </label>
              <input
                value={editClassName}
                onChange={(event) => setEditClassName(event.target.value)}
                required
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-[#154d78]"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-gray-700">
                Description
              </label>
              <textarea
                value={editClassDescription}
                onChange={(event) =>
                  setEditClassDescription(event.target.value)
                }
                rows={3}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-[#154d78]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingClass(null)}
                disabled={Boolean(actionLoading)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-700"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={Boolean(actionLoading)}
                className="rounded-lg bg-[#154d78] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {actionLoading.startsWith("edit-")
                  ? "Saving..."
                  : "Save changes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDialog && (
        <ConfirmDialog
          isOpen={Boolean(confirmDialog)}
          title={confirmDialog.title}
          description={confirmDialog.description}
          confirmLabel={confirmDialog.confirmLabel}
          loadingLabel={confirmDialog.loadingLabel}
          cancelLabel="Cancel"
          confirmVariant="danger"
          isLoading={Boolean(actionLoading)}
          onConfirm={confirmDialog.onConfirm}
          onCancel={() => {
            if (!actionLoading) {
              setConfirmDialog(null);
            }
          }}
        />
      )}
    </div>
  );
}



