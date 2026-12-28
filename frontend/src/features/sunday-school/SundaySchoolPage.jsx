
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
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
  Search,
  X,
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useToast } from "../../components/ui/ToastProvider";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import InlineLoadError from "../../components/ui/InlineLoadError";
import Select from "../../components/ui/Select";
import { apiErrorMessage } from "../../lib/apiClient";
import useEscapeKey from "../../hooks/useEscapeKey";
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
  transferMembersToSundaySchoolClass,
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

function getLagosClock() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );

  return {
    date: `${values.year}-${values.month}-${values.day}`,
    weekday: values.weekday,
    hour: Number(values.hour),
  };
}

function getSundayDate(date) {
  const sunday = new Date(`${date}T12:00:00Z`);
  const daysUntilSunday = (7 - sunday.getUTCDay()) % 7;
  sunday.setUTCDate(sunday.getUTCDate() + daysUntilSunday);
  return sunday.toISOString().slice(0, 10);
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
  if (status === "locked") return "Locked";
  if (status === "submitted") return "Submitted";
  if (status === "reopened") return "Reopened";
  return "Open";
}

function StatusBadge({ status }) {
  const styles = {
    locked: "bg-gray-100 text-gray-600",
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
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const isTeacher = isSundaySchoolTeacher(user);
  const isAdmin = isSuperAdmin(user);

  const [classes, setClasses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState([]);
  const [loadingClassId, setLoadingClassId] = useState(null);

  const [className, setClassName] = useState("");
  const [classDescription, setClassDescription] = useState("");
  const [savingClass, setSavingClass] = useState(false);
  const [classSetupStep, setClassSetupStep] = useState(0);
  const [teacherDirectoryOpen, setTeacherDirectoryOpen] = useState(false);
  const [setupClassId, setSetupClassId] = useState(null);
  const [setupTeacherMode, setSetupTeacherMode] = useState("existing");
  const [setupTeacherId, setSetupTeacherId] = useState("");
  const [setupMemberId, setSetupMemberId] = useState("");
  const [setupTeacherName, setSetupTeacherName] = useState("");
  const [setupTeacherEmail, setSetupTeacherEmail] = useState("");
  const [setupProcessing, setSetupProcessing] = useState(false);

  const [selectedTeachers, setSelectedTeachers] = useState({});
  const [selectedMembers, setSelectedMembers] = useState({});
  const [memberSearchByClass, setMemberSearchByClass] = useState({});
  const [enrollmentClass, setEnrollmentClass] = useState(null);
  const [transferSourceClass, setTransferSourceClass] = useState(null);
  const [transferRoster, setTransferRoster] = useState([]);
  const [transferTargetClassId, setTransferTargetClassId] = useState("");
  const [transferMemberIds, setTransferMemberIds] = useState([]);
  const [transferTeacher, setTransferTeacher] = useState(false);
  const [transferLoading, setTransferLoading] = useState(false);

  const [confirmDialog, setConfirmDialog] = useState(null);
  const [editingClass, setEditingClass] = useState(null);
  const [editClassName, setEditClassName] = useState("");
  const [editClassDescription, setEditClassDescription] = useState("");
  const [expandedClassId, setExpandedClassId] = useState(null);
  const [managedClassId, setManagedClassId] = useState(null);
  const [classRosters, setClassRosters] = useState({});
  const [rosterLoadingId, setRosterLoadingId] = useState(null);
  const [rosterModalClassId, setRosterModalClassId] = useState(null);
  const [rosterModalError, setRosterModalError] = useState("");
  const [rosterSearch, setRosterSearch] = useState("");
  const rosterSearchInputRef = useRef(null);
  const [actionLoading, setActionLoading] = useState("");
  const [teacherActionLoading, setTeacherActionLoading] = useState("");
  const [lagosClock, setLagosClock] = useState(getLagosClock);

  const attendanceDate = getSundayDate(lagosClock.date);
  const attendanceWindowOpen =
    lagosClock.weekday === "Sun" && lagosClock.hour >= 6;

  const closeRosterModal = useCallback(() => {
    setRosterModalClassId(null);
    setRosterModalError("");
    setRosterSearch("");
  }, []);

  useEscapeKey(closeRosterModal, Boolean(rosterModalClassId));

  useEffect(() => {
    if (!rosterModalClassId) return undefined;

    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => {
      rosterSearchInputRef.current?.focus();
    });

    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [rosterModalClassId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLagosClock(getLagosClock());
    }, 30_000);

    return () => window.clearInterval(timer);
  }, []);

  const availableEnrollmentMembers = useMemo(() => {
    const enrolledMemberIds = new Set(
      classes
        .filter((classItem) => classItem.is_active !== false)
        .flatMap((classItem) => classItem.active_member_ids || [])
        .map(String),
    );

    return members.filter(
      (member) =>
        !member.isAdmin &&
        !member.is_admin &&
        !enrolledMemberIds.has(String(member.id)),
    );
  }, [classes, members]);

  const enrollmentClassId = enrollmentClass?.id;
  const selectedForEnrollment = enrollmentClass
    ? selectedMembers[enrollmentClass.id] || []
    : [];
  const enrollmentSearch = enrollmentClass
    ? (memberSearchByClass[enrollmentClass.id] || "").trim().toLowerCase()
    : "";
  const filteredEnrollmentMembers = availableEnrollmentMembers.filter(
    (member) =>
      `${memberName(member)} ${member.email || ""}`
        .toLowerCase()
        .includes(enrollmentSearch),
  );
  const allVisibleEnrollmentMembersSelected =
    filteredEnrollmentMembers.length > 0 &&
    filteredEnrollmentMembers.every((member) =>
      selectedForEnrollment.includes(String(member.id)),
    );
  const managedClass =
    classes.find((classItem) => String(classItem.id) === String(managedClassId)) ||
    null;
  const managedClassTeacherIds = (managedClass?.teachers || []).map(
    (teacher) => String(teacherId(teacher)),
  );
  const availableManagedTeachers = teachers.filter(
    (teacher) =>
      !managedClassTeacherIds.includes(String(teacher.id)) &&
      !classes.some(
        (classItem) =>
          String(classItem.id) !== String(managedClass?.id) &&
          (classItem.teachers || []).some(
            (assignedTeacher) =>
              String(teacherId(assignedTeacher)) === String(teacher.id),
          ),
      ),
  );
  const isManagedRosterExpanded =
    managedClass && expandedClassId === managedClass.id;
  const managedRoster = managedClass
    ? classRosters[managedClass.id] || []
    : [];
  const rosterModalClass =
    classes.find(
      (classItem) => String(classItem.id) === String(rosterModalClassId),
    ) || null;
  const rosterModalMembers = rosterModalClass
    ? classRosters[rosterModalClass.id] || []
    : [];
  const rosterModalMemberCount = rosterModalClass
    ? Object.prototype.hasOwnProperty.call(classRosters, rosterModalClass.id)
      ? rosterModalMembers.length
      : Number(rosterModalClass.active_member_count ?? 0)
    : 0;
  const filteredRosterMembers = rosterModalMembers.filter((enrollment) =>
    memberName(enrollment.member)
      .toLowerCase()
      .includes(rosterSearch.trim().toLowerCase()),
  );
  const setupClass =
    classes.find((classItem) => String(classItem.id) === String(setupClassId)) ||
    null;
  const setupEligibleMembers = members.filter(
    (member) =>
      !member.isAdmin &&
      !member.is_admin &&
      member.email?.trim(),
  );
  const availableSetupTeachers = teachers.filter(
    (teacher) =>
      teacher.isActive !== false &&
      !classes.some(
        (classItem) =>
          (classItem.teachers || []).some(
            (assignedTeacher) =>
              String(teacherId(assignedTeacher)) === String(teacher.id),
          ),
      ),
  );
  const availableTransferTargets = classes.filter(
    (classItem) =>
      classItem.is_active !== false &&
      String(classItem.id) !== String(transferSourceClass?.id) &&
      Number(classItem.active_member_count ?? 0) === 0 &&
      (classItem.teachers || []).length === 0,
  );
  const transferTargetClass = availableTransferTargets.find(
    (classItem) => String(classItem.id) === String(transferTargetClassId),
  );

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

      const results = await Promise.allSettled(requests);
      const failures = [];
      const getLoadedList = (result, label) => {
        if (result.status === "fulfilled") return toList(result.value);

        failures.push(
          `${label}: ${apiErrorMessage(result.reason, `${label} could not be loaded.`)}`,
        );
        return null;
      };

      const loadedClasses = getLoadedList(results[0], "Classes");
      const loadedSessions = getLoadedList(results[1], "Attendance sessions");

      if (loadedClasses) setClasses(loadedClasses);
      if (loadedSessions) setSessions(loadedSessions);

      if (isAdmin) {
        const loadedTeachers = getLoadedList(results[2], "Teachers");
        const loadedMembers = getLoadedList(results[3], "Members");

        if (loadedTeachers) setTeachers(
          loadedTeachers.filter(
            (account) =>
              account.role === "sunday_school_teacher" ||
              account.isSundaySchoolTeacher === true,
          ),
        );
        if (loadedMembers) setMembers(loadedMembers);
      }

      setLoadErrors([...new Set(failures)]);
    } catch (error) {
      setLoadErrors([
        apiErrorMessage(error, "Sunday School information could not be loaded."),
      ]);
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function openAttendance(classItem) {
    const hasCurrentSession = sessions.some(
      (session) =>
        String(session.class_id) === String(classItem.id) &&
        session.date === attendanceDate,
    );
    if (
      loadingClassId ||
      classItem.is_active === false ||
      (!hasCurrentSession &&
        Number(classItem.active_member_count ?? 0) === 0) ||
      !attendanceWindowOpen
    ) return;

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
      toast.apiError(error, "The attendance session could not be opened.");
    } finally {
      setLoadingClassId(null);
    }
  }

  async function handleCreateClass(event) {
    event.preventDefault();

    if (!className.trim()) {
      toast.warning("Enter a class name.");
      return;
    }

    setSavingClass(true);

    try {
      const createdClass = await createSundaySchoolClass({
        name: className.trim(),
        description: classDescription.trim(),
      });

      if (!createdClass?.id) {
        throw new Error("The new class could not be opened for setup.");
      }

      setClasses((current) => [
        createdClass,
        ...current.filter(
          (classItem) => String(classItem.id) !== String(createdClass.id),
        ),
      ]);
      setSetupClassId(createdClass.id);
      setClassSetupStep(2);
      setSetupTeacherMode("existing");
      setSetupTeacherId("");
      setSetupMemberId("");
      setClassName("");
      setClassDescription("");
      toast.success("Class created. Next, assign a teacher.");
      await loadDashboard();
    } catch (error) {
      toast.apiError(error, "Could not create the class.");
    } finally {
      setSavingClass(false);
    }
  }

  async function handleSetupTeacher(event) {
    event.preventDefault();

    if (!setupClassId) {
      toast.warning("Create the class before assigning a teacher.");
      return;
    }

    setSetupProcessing(true);
    let teacherAccountId;
    let teacherAccountCreated = false;

    try {
      if (setupTeacherMode === "existing") {
        if (!setupTeacherId) {
          toast.warning("Choose an existing teacher.");
          return;
        }
        teacherAccountId = Number(setupTeacherId);
      } else if (setupTeacherMode === "promote") {
        if (!setupMemberId) {
          toast.warning("Choose a member to promote.");
          return;
        }

        const account = await promoteMemberToAdmin({
          member_id: Number(setupMemberId),
          role: "sunday_school_teacher",
        });
        teacherAccountCreated = true;
        teacherAccountId = account?.id;
      } else {
        if (!setupTeacherName.trim() || !setupTeacherEmail.trim()) {
          toast.warning("Enter the teacher's name and email address.");
          return;
        }

        const account = await createAdminAccount({
          name: setupTeacherName.trim(),
          email: setupTeacherEmail.trim(),
          role: "sunday_school_teacher",
        });
        teacherAccountCreated = true;
        teacherAccountId = account?.id;
      }

      if (!teacherAccountId) {
        throw new Error(
          "The teacher account was created, but its account ID was not returned.",
        );
      }

      try {
        await assignSundaySchoolTeacher(
          setupClassId,
          Number(teacherAccountId),
        );
      } catch (error) {
        if (teacherAccountCreated) {
          await loadDashboard();
          setSetupTeacherMode("existing");
          setSetupTeacherId(String(teacherAccountId));
          toast.warning(
            `Teacher account was created, but assignment failed. ${apiErrorMessage(
              error,
              "Please select the teacher and try again.",
            )}`,
            { title: "Teacher created, assignment incomplete", duration: 0 },
          );
          return;
        }
        throw error;
      }

      if (setupTeacherMode === "create") {
        toast.success(
          "Teacher created and assigned. A temporary password will be sent by email.",
        );
      } else if (setupTeacherMode === "promote") {
        toast.success("Member promoted and assigned as class teacher.");
      } else {
        toast.success("Teacher assigned to class.");
      }

      await loadDashboard();
      setClassSetupStep(3);
    } catch (error) {
      toast.apiError(error, "Could not assign a teacher to the class.");
    } finally {
      setSetupProcessing(false);
    }
  }

  function closeClassSetup() {
    if (setupProcessing || savingClass) return;

    setClassSetupStep(0);
    setSetupClassId(null);
    setClassName("");
    setClassDescription("");
    setSetupTeacherMode("existing");
    setSetupTeacherId("");
    setSetupMemberId("");
    setSetupTeacherName("");
    setSetupTeacherEmail("");
  }

    async function handleTeacherStatusChange(teacher, shouldActivate) {
    if (!teacher.id) {
      toast.warning("Teacher account ID is unavailable.");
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
            toast.apiError(error, "Could not suspend teacher account.");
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
      toast.apiError(error, "Could not reactivate teacher account.");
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
          toast.apiError(error, "Could not delete teacher account.");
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
          toast.apiError(error, "Could not archive this class.");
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
      toast.apiError(error, "Could not restore this class.");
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
      toast.warning("Class name cannot be empty.");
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
      toast.apiError(error, "Could not update the class.");
    } finally {
      setActionLoading("");
    }
  }

  async function handleAssignTeacher(classItem) {
    const selectedId = selectedTeachers[classItem.id];

    if (!selectedId) {
      toast.warning("Select a teacher first.");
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
      toast.apiError(error, "Could not assign this teacher.");
    } finally {
      setActionLoading("");
    }
  }

  async function handleRemoveTeacher(classItem, teacher) {
    const id = teacherId(teacher);

    if (!id) {
      toast.warning("Teacher ID is unavailable.");
      return;
    }

    setActionLoading(`remove-teacher-${classItem.id}`);

    try {
      await removeSundaySchoolTeacher(classItem.id, id);
      toast.success("Teacher removed from class.");
      await loadDashboard();
    } catch (error) {
      toast.apiError(error, "Could not remove this teacher.");
    } finally {
      setActionLoading("");
    }
  }

  async function handleEnrollment(classItem) {
    const memberIds = selectedMembers[classItem.id] || [];

    if (memberIds.length === 0) {
      toast.warning("Select at least one member.");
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
          failed.push(
            apiErrorMessage(error, `Member ${memberId} could not be enrolled.`),
          );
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

      if (
        successful > 0 &&
        classSetupStep === 3 &&
        String(setupClassId) === String(classItem.id)
      ) {
        setEnrollmentClass(null);
        setClassSetupStep(4);
      }
    } finally {
      setActionLoading("");
    }
  }

  async function openTransferDialog(sourceClass) {
    setTransferSourceClass(sourceClass);
    setTransferMemberIds([]);
    setTransferTeacher(false);
    setTransferTargetClassId("");
    setTransferRoster([]);
    setTransferLoading(true);

    try {
      const roster = await getSundaySchoolClassRoster(sourceClass.id);
      setTransferRoster(toList(roster));
    } catch (error) {
      setTransferSourceClass(null);
      toast.apiError(error, "The source class roster could not be loaded.");
    } finally {
      setTransferLoading(false);
    }
  }

  async function handleTransferMembers() {
    if (!transferSourceClass || !transferTargetClassId) {
      toast.warning("Choose an empty destination class.");
      return;
    }
    if (transferMemberIds.length === 0) {
      toast.warning("Select at least one member to transfer.");
      return;
    }

    setTransferLoading(true);
    try {
      await transferMembersToSundaySchoolClass(
        Number(transferTargetClassId),
        {
          sourceClassId: transferSourceClass.id,
          memberIds: transferMemberIds.map(Number),
          transferTeacher,
        },
      );
      toast.success(
        `${transferMemberIds.length} member(s) transferred from ${transferSourceClass.name}.`,
      );
      setTransferSourceClass(null);
      setManagedClassId(null);
      await loadDashboard();
    } catch (error) {
      toast.apiError(error, "The selected members could not be transferred.");
    } finally {
      setTransferLoading(false);
    }
  }

  async function loadClassRoster(classItem) {
    if (classRosters[classItem.id]) return;
    setRosterLoadingId(classItem.id);

    try {
      const roster = await getSundaySchoolClassRoster(classItem.id);

      setClassRosters((current) => ({
        ...current,
        [classItem.id]: toList(roster),
      }));
    } finally {
      setRosterLoadingId(null);
    }
  }

  async function toggleRoster(classItem) {
    if (expandedClassId === classItem.id) {
      setExpandedClassId(null);
      return;
    }

    setExpandedClassId(classItem.id);

    try {
      await loadClassRoster(classItem);
    } catch (error) {
      toast.apiError(error, "Could not load the class roster.");
    }
  }

  async function openRosterModal(classItem) {
    setRosterModalClassId(classItem.id);
    setRosterModalError("");
    setRosterSearch("");

    try {
      await loadClassRoster(classItem);
    } catch (error) {
      setRosterModalError(
        apiErrorMessage(error, "Could not load the class roster."),
      );
    }
  }

  async function retryRosterModal() {
    if (!rosterModalClass) return;

    setRosterModalError("");
    try {
      await loadClassRoster(rosterModalClass);
    } catch (error) {
      setRosterModalError(
        apiErrorMessage(error, "Could not load the class roster."),
      );
    }
  }

  function trapRosterDialogFocus(event) {
    if (event.key !== "Tab") return;

    const focusableElements = event.currentTarget.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    if (!firstElement || !lastElement) return;
    if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  }

  const recentSessions = [...sessions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          {!isTeacher && (
            <button
              type="button"
              onClick={() => navigate("/attendance")}
              className="mb-3 inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 transition hover:border-[#154d78]/30 hover:bg-[#154d78]/5 hover:text-[#154d78] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to attendance services
            </button>
          )}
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

      </header>

      {loadErrors.length > 0 && (
        <InlineLoadError
          title="Some Sunday School data is unavailable"
          message={loadErrors.join(" ")}
          onRetry={loadDashboard}
          isRetrying={isLoading}
        />
      )}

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
              {attendanceWindowOpen
                ? "Select a class to continue its attendance session."
                : "Sunday School attendance is available Sundays from 6:00 AM to 11:59 PM Nigeria time."}
            </p>
          </div>

          <CalendarDays className="h-10 w-10 text-white/80" />
        </div>
      </section>

      {classSetupStep > 0 && isAdmin && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-gray-950/50 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (
              event.target === event.currentTarget &&
              !setupProcessing &&
              !savingClass
            ) {
              closeClassSetup();
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="class-setup-title"
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4 sm:px-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[#154d78]">
                  Sunday School setup
                </p>
                <h2
                  id="class-setup-title"
                  className="mt-1 text-lg font-semibold text-gray-900"
                >
                  {classSetupStep === 1
                    ? "Create a class"
                    : classSetupStep === 2
                      ? "Assign a teacher"
                      : classSetupStep === 3
                        ? "Add members"
                        : "Class setup complete"}
                </h2>
                {classSetupStep < 4 && (
                  <p className="mt-1 text-sm text-gray-500">
                    Step {classSetupStep} of 3
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeClassSetup}
                disabled={setupProcessing || savingClass}
                aria-label="Close class setup"
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
              {classSetupStep === 1 && (
                <form onSubmit={handleCreateClass} className="space-y-4">
                  <div>
                    <label
                      htmlFor="setup-class-name"
                      className="mb-1.5 block text-sm font-medium text-gray-700"
                    >
                      Class name
                    </label>
                    <input
                      id="setup-class-name"
                      value={className}
                      onChange={(event) => setClassName(event.target.value)}
                      placeholder="e.g. Beginners"
                      required
                      autoFocus
                      className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#154d78] focus:ring-2 focus:ring-[#154d78]/10"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="setup-class-description"
                      className="mb-1.5 block text-sm font-medium text-gray-700"
                    >
                      Description <span className="font-normal text-gray-400">(optional)</span>
                    </label>
                    <textarea
                      id="setup-class-description"
                      value={classDescription}
                      onChange={(event) =>
                        setClassDescription(event.target.value)
                      }
                      placeholder="Add a short description"
                      rows={3}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#154d78] focus:ring-2 focus:ring-[#154d78]/10"
                    />
                  </div>
                  <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                    <button
                      type="button"
                      onClick={closeClassSetup}
                      className="rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingClass}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60] disabled:opacity-50 cursor-pointer"
                    >
                      {savingClass ? "Creating class..." : "Create and continue"}
                    </button>
                  </div>
                </form>
              )}

              {classSetupStep === 2 && setupClass && (
                <form onSubmit={handleSetupTeacher} className="space-y-4">
                  <div className="rounded-lg bg-gray-50 px-3 py-2.5 text-sm text-gray-700">
                    Setting up <span className="font-semibold">{setupClass.name}</span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      ["existing", "Assign teacher"],
                      ["promote", "Promote member"],
                      ["create", "Create teacher"],
                    ].map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={setupTeacherMode === mode}
                        onClick={() => setSetupTeacherMode(mode)}
                        className={`${`rounded-lg border px-3 py-2.5 text-sm font-medium transition ${
                          setupTeacherMode === mode
                            ? "border-[#154d78] bg-[#154d78]/5 text-[#154d78]"
                            : "border-gray-200 text-gray-600 hover:bg-gray-50"
                        }`} cursor-pointer`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {setupTeacherMode === "existing" && (
                    <div>
                      <Select
                        label="Available teacher"
                        id="setup-existing-teacher"
                        value={setupTeacherId}
                        onChange={(event) =>
                          setSetupTeacherId(event.target.value)
                        }
                        required
                        disabled={availableSetupTeachers.length === 0}
                        placeholder={
                          availableSetupTeachers.length
                            ? "Choose a teacher"
                            : "No available teacher accounts"
                        }
                        options={availableSetupTeachers.map((teacher) => ({
                          value: teacher.id,
                          label: `${teacher.name}${teacher.email ? ` (${teacher.email})` : ""}`,
                        }))}
                      />
                      {availableSetupTeachers.length === 0 && (
                        <p className="mt-2 text-xs text-gray-500">
                          Create a teacher account or promote an existing member to continue.
                        </p>
                      )}
                    </div>
                  )}

                  {setupTeacherMode === "promote" && (
                    <div>
                      <Select
                        label="Church member"
                        id="setup-member-teacher"
                        value={setupMemberId}
                        onChange={(event) =>
                          setSetupMemberId(event.target.value)
                        }
                        required
                        disabled={setupEligibleMembers.length === 0}
                        placeholder={
                          setupEligibleMembers.length
                            ? "Choose a member"
                            : "No eligible members with email addresses"
                        }
                        options={setupEligibleMembers.map((member) => ({
                          value: member.id,
                          label: `${memberName(member)} · ${member.email}`,
                        }))}
                      />
                      <p className="mt-2 text-xs text-gray-500">
                        Members need an email address and cannot already have an admin account.
                      </p>
                    </div>
                  )}

                  {setupTeacherMode === "create" && (
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="setup-teacher-name"
                          className="mb-1.5 block text-sm font-medium text-gray-700"
                        >
                          Teacher name
                        </label>
                        <input
                          id="setup-teacher-name"
                          value={setupTeacherName}
                          onChange={(event) =>
                            setSetupTeacherName(event.target.value)
                          }
                          placeholder="Teacher's full name"
                          required
                          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#154d78] focus:ring-2 focus:ring-[#154d78]/10"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="setup-teacher-email"
                          className="mb-1.5 block text-sm font-medium text-gray-700"
                        >
                          Email address
                        </label>
                        <input
                          id="setup-teacher-email"
                          type="email"
                          value={setupTeacherEmail}
                          onChange={(event) =>
                            setSetupTeacherEmail(event.target.value)
                          }
                          placeholder="teacher@example.com"
                          required
                          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm outline-none focus:border-[#154d78] focus:ring-2 focus:ring-[#154d78]/10"
                        />
                      </div>
                      <p className="text-xs text-gray-500">
                        A temporary password will be sent to this email.
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap justify-between gap-2 border-t border-gray-100 pt-4">
                    <button
                      type="button"
                      onClick={() => setClassSetupStep(3)}
                      disabled={setupProcessing}
                      className="rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
                    >
                      Assign later
                    </button>
                    <button
                      type="submit"
                      disabled={
                        setupProcessing ||
                        (setupTeacherMode === "existing" && !setupTeacherId) ||
                        (setupTeacherMode === "promote" && !setupMemberId) ||
                        (setupTeacherMode === "create" &&
                          (!setupTeacherName.trim() ||
                            !setupTeacherEmail.trim()))
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      {setupProcessing
                        ? "Setting up teacher..."
                        : "Assign and continue"}
                    </button>
                  </div>
                </form>
              )}

              {classSetupStep === 3 && setupClass && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-green-100 bg-green-50 p-4">
                    <p className="text-sm font-semibold text-green-800">
                      {setupClass.teachers?.length
                        ? "Teacher assigned"
                        : "Class created"}
                    </p>
                    <p className="mt-1 text-sm text-green-700">
                      Add members now, or skip this step and do it later.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEnrollmentClass(setupClass)}
                    disabled={Boolean(actionLoading)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#154d78]/20 bg-[#154d78]/5 px-4 py-3 text-sm font-semibold text-[#154d78] transition hover:bg-[#154d78]/10 disabled:opacity-50 cursor-pointer"
                  >
                    <UserPlus className="h-4 w-4" />
                    Choose class members
                  </button>
                  <div className="flex justify-between gap-2 border-t border-gray-100 pt-4">
                    <button
                      type="button"
                      onClick={() => setClassSetupStep(4)}
                      className="rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 cursor-pointer"
                    >
                      Skip for now
                    </button>
                    <button
                      type="button"
                      onClick={() => setClassSetupStep(4)}
                      className="rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60] cursor-pointer"
                    >
                      Continue
                    </button>
                  </div>
                </div>
              )}

              {classSetupStep === 4 && setupClass && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 rounded-xl border border-green-100 bg-green-50 p-4">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-green-100 text-green-700">
                      <ClipboardCheck className="h-5 w-5" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-green-900">
                        {setupClass.name} is ready
                      </h3>
                      <p className="mt-1 text-sm text-green-700">
                        You can manage this class anytime from its card.
                      </p>
                    </div>
                  </div>
                  <div className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                    <div className="flex justify-between gap-3 px-4 py-3 text-sm">
                      <span className="text-gray-500">Teacher</span>
                      <span className="text-right font-medium text-gray-900">
                        {setupClass.teachers?.length
                          ? setupClass.teachers.map((teacher) => teacher.name).join(", ")
                          : "Not assigned"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 px-4 py-3 text-sm">
                      <span className="text-gray-500">Enrolled members</span>
                      <span className="font-medium text-gray-900">
                        {Number(setupClass.active_member_count ?? 0)}
                      </span>
                    </div>
                  </div>
                  <div className="flex justify-end border-t border-gray-100 pt-4">
                    <button
                      type="button"
                      onClick={closeClassSetup}
                      className="rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60] cursor-pointer"
                    >
                      Finish
                    </button>
                  </div>
                </div>
              )}

              {classSetupStep > 1 && !setupClass && (
                <div className="py-8 text-center">
                  <p className="text-sm text-gray-600">
                    Loading the new class...
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              {isTeacher ? "My Assigned Classes" : "Sunday School Classes"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {isAdmin
                ? "Manage class assignments and open attendance."
                : "View your class roster any day. Attendance recording opens Sunday at 6:00 AM."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-gray-500">
              {classes.length} {classes.length === 1 ? "class" : "classes"}
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setClassName("");
                  setClassDescription("");
                  setSetupClassId(null);
                  setSetupTeacherMode("existing");
                  setSetupTeacherId("");
                  setSetupMemberId("");
                  setClassSetupStep(1);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#103d60] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Set up class
              </button>
            )}
          </div>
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

              return (
                <article
                  key={classItem.id}
                  className={`relative rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition hover:border-[#154d78]/30 hover:shadow-md ${
                    isTeacher ? "cursor-pointer" : ""
                  }`}
                >
                  {(isAdmin || isTeacher) && (
                    <button
                      type="button"
                      onClick={() =>
                        isAdmin
                          ? setManagedClassId(classItem.id)
                          : openRosterModal(classItem)
                      }
                      aria-label={
                        isAdmin
                          ? `Manage ${classItem.name}`
                          : `View members of ${classItem.name}`
                      }
                      className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#154d78]"
                    />
                  )}

                  <div
                    className={`relative z-10 ${
                      isAdmin || isTeacher ? "pointer-events-none" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#154d78]/10 text-[#154d78]">
                          <BookOpen className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-gray-900">
                            {classItem.name}
                          </h3>
                          <span
                            className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              classItem.is_active === false
                                ? "bg-gray-100 text-gray-600"
                                : "bg-green-50 text-green-700"
                            }`}
                          >
                            {classItem.is_active === false
                              ? "Archived"
                              : "Active"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-3 text-xs text-gray-500">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5" />
                        {Number(classItem.active_member_count ?? 0)} enrolled
                      </span>
                      <span className="inline-flex items-center gap-2">
                        {isTeacher && (
                          <span className="font-medium text-[#154d78]">
                            View members
                          </span>
                        )}
                        {existingSession && (
                          <StatusBadge status={existingSession.status} />
                        )}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => openAttendance(classItem)}
                      disabled={
                        Boolean(loadingClassId) ||
                        classItem.is_active === false ||
                        (Number(classItem.active_member_count ?? 0) === 0 &&
                          !existingSession) ||
                        !attendanceWindowOpen
                      }
                      className="pointer-events-auto relative mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#154d78] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-[#103d60] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                    >
                      <ClipboardCheck className="h-4 w-4" />
                      {loadingClassId === classItem.id
                        ? "Opening..."
                        : !attendanceWindowOpen
                          ? "Available Sunday from 6 AM"
                        : Number(classItem.active_member_count ?? 0) === 0 &&
                            !existingSession
                          ? "Add members before attendance"
                        : existingSession
                          ? "Continue attendance"
                          : "Start attendance"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {isAdmin && (
        <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <button
            type="button"
            onClick={() =>
              setTeacherDirectoryOpen((isOpen) => !isOpen)
            }
            aria-expanded={teacherDirectoryOpen}
            className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left transition hover:bg-gray-50 sm:px-5 cursor-pointer"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4a2969]/10 text-[#4a2969]">
                <GraduationCap className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-gray-900">
                  Teacher accounts
                </span>
                <span className="mt-0.5 block text-xs text-gray-500">
                  {teachers.length}{" "}
                  {teachers.length === 1 ? "teacher" : "teachers"}
                </span>
              </span>
            </span>
            <ChevronDown
              className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${
                teacherDirectoryOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {teacherDirectoryOpen && (
            <div className="border-t border-gray-100 px-4 sm:px-5">
              {teachers.length === 0 ? (
                <p className="py-4 text-sm text-gray-500">
                  No Sunday School teacher accounts have been created yet.
                </p>
              ) : (
                <div className="divide-y divide-gray-100">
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
                              onClick={() =>
                                handleTeacherStatusChange(teacher, false)
                              }
                              disabled={
                                Boolean(actionLoading) ||
                                Boolean(teacherActionLoading)
                              }
                              className="rounded-lg border border-amber-200 px-3 py-2 text-xs font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-50 cursor-pointer"
                            >
                              Suspend
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                handleTeacherStatusChange(teacher, true)
                              }
                              disabled={
                                Boolean(actionLoading) ||
                                Boolean(teacherActionLoading)
                              }
                              className="rounded-lg border border-[#154d78]/20 px-3 py-2 text-xs font-medium text-[#154d78] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
                            >
                              {teacherActionLoading === String(teacher.id)
                                ? "Reactivating..."
                                : "Reactivate"}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteTeacher(teacher)}
                            disabled={
                              Boolean(actionLoading) ||
                              Boolean(teacherActionLoading)
                            }
                            className="rounded-lg border border-red-100 px-3 py-2 text-xs font-medium text-[#9e263b] hover:bg-red-50 disabled:opacity-50 cursor-pointer"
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
          )}
        </section>
      )}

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
            {recentSessions.map((session) => {
              return (
              <button
                key={session.id}
                type="button"
                onClick={() =>
                  navigate(`/sunday-school/sessions/${session.id}`)
                }
                className="flex w-full flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 text-left last:border-b-0 hover:bg-gray-50 cursor-pointer"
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
              );
            })}
          </div>
        )}
           </section>

      {managedClass && isAdmin && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-gray-950/50 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (
              event.target === event.currentTarget &&
              !actionLoading
            ) {
              setManagedClassId(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="manage-class-title"
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#154d78]">
                  Class management
                </p>
                <h2
                  id="manage-class-title"
                  className="mt-1 truncate text-lg font-semibold text-gray-900"
                >
                  {managedClass.name}
                </h2>
                {managedClass.description && (
                  <p className="mt-1 line-clamp-2 text-sm text-gray-500">
                    {managedClass.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setManagedClassId(null)}
                disabled={Boolean(actionLoading)}
                aria-label="Close class management"
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <section className="rounded-xl border border-[#4a2969]/15 bg-[#4a2969]/[0.04] p-4">
                <div className="mb-3 flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#4a2969]/10 text-[#4a2969]">
                    <GraduationCap className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900">
                      Teachers
                    </h3>
                    <p className="text-xs text-gray-500">
                      Manage who leads this class.
                    </p>
                  </div>
                </div>

                <div className="mb-3 space-y-2">
                  {(managedClass.teachers || []).length === 0 ? (
                    <p className="rounded-lg bg-white px-3 py-2 text-sm text-gray-500">
                      No teachers assigned.
                    </p>
                  ) : (
                    managedClass.teachers.map((teacher) => (
                      <div
                        key={teacherId(teacher)}
                        className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2"
                      >
                        <span className="truncate text-sm font-medium text-gray-800">
                          {teacher.name}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleRemoveTeacher(managedClass, teacher)
                          }
                          disabled={Boolean(actionLoading)}
                          title="Remove teacher"
                          aria-label={`Remove ${teacher.name} from this class`}
                          className="shrink-0 rounded-lg p-2 text-gray-400 transition hover:bg-red-50 hover:text-[#9e263b] disabled:opacity-40 cursor-pointer"
                        >
                          <UserMinus className="h-4 w-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {managedClass.is_active !== false && (
                  <div className="space-y-2">
                    <Select
                      id={`teacher-select-${managedClass.id}`}
                      aria-label={`Select teacher for ${managedClass.name}`}
                      value={selectedTeachers[managedClass.id] || ""}
                      onChange={(event) =>
                        setSelectedTeachers((current) => ({
                          ...current,
                          [managedClass.id]: event.target.value,
                        }))
                      }
                      disabled={availableManagedTeachers.length === 0}
                      placeholder={
                        availableManagedTeachers.length === 0
                          ? "No available teachers"
                          : "Choose a teacher"
                      }
                      options={availableManagedTeachers.map((teacher) => ({
                        value: teacher.id,
                        label: teacher.name,
                      }))}
                    />
                    <button
                      type="button"
                      onClick={() => handleAssignTeacher(managedClass)}
                      disabled={
                        !selectedTeachers[managedClass.id] ||
                        Boolean(actionLoading) ||
                        availableManagedTeachers.length === 0
                      }
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#4a2969] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-[#392052] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                    >
                      <UserPlus className="h-4 w-4" />
                      {actionLoading === `teacher-${managedClass.id}`
                        ? "Assigning teacher..."
                        : "Assign teacher"}
                    </button>
                  </div>
                )}
              </section>

              {managedClass.is_active !== false && (
                <button
                  type="button"
                  onClick={() => setEnrollmentClass(managedClass)}
                  disabled={Boolean(actionLoading)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#154d78]/20 bg-[#154d78]/5 px-4 py-3 text-sm font-semibold text-[#154d78] transition hover:bg-[#154d78]/10 disabled:opacity-50 cursor-pointer"
                >
                  <UserPlus className="h-4 w-4" />
                  Add members
                  <span className="ml-auto text-xs font-medium text-gray-500">
                    {managedClass.active_member_count ?? 0} enrolled
                  </span>
                </button>
              )}

              {managedClass.is_active !== false &&
                Number(managedClass.active_member_count ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => openTransferDialog(managedClass)}
                    disabled={Boolean(actionLoading) || transferLoading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                  >
                    <Users className="h-4 w-4" />
                    Transfer selected members
                  </button>
                )}

              <section className="overflow-hidden rounded-xl border border-gray-200">
                <button
                  type="button"
                  onClick={() => toggleRoster(managedClass)}
                  aria-expanded={Boolean(isManagedRosterExpanded)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gray-50 cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#154d78]/10 text-[#154d78]">
                      <Users className="h-4 w-4" />
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-gray-900">
                        Enrolled members
                      </span>
                      <span className="mt-0.5 block text-xs text-gray-500">
                        {Number(managedClass.active_member_count ?? 0)}{" "}
                        {Number(managedClass.active_member_count ?? 0) === 1
                          ? "member"
                          : "members"}
                      </span>
                    </span>
                  </span>
                  {isManagedRosterExpanded ? (
                    <ChevronUp className="h-4 w-4 text-gray-500" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-gray-500" />
                  )}
                </button>

                {isManagedRosterExpanded && (
                  <div className="border-t border-gray-100">
                    {rosterLoadingId === managedClass.id ? (
                      <p className="px-4 py-5 text-sm text-gray-500">
                        Loading roster...
                      </p>
                    ) : managedRoster.length === 0 ? (
                      <p className="px-4 py-5 text-sm text-gray-500">
                        No members enrolled in this class.
                      </p>
                    ) : (
                      <div className="max-h-56 divide-y divide-gray-100 overflow-y-auto">
                        {managedRoster.map((enrollment) => (
                          <div
                            key={enrollment.id}
                            className="flex items-center gap-3 px-4 py-3"
                          >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#154d78]/10 text-xs font-semibold text-[#154d78]">
                              {memberName(enrollment.member)
                                .split(/\s+/)
                                .slice(0, 2)
                                .map((part) => part[0])
                                .join("")
                                .toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-gray-900">
                                {memberName(enrollment.member)}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>

            <footer className="flex flex-wrap justify-between gap-2 border-t border-gray-100 bg-gray-50 px-5 py-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const classToEdit = managedClass;
                    setManagedClassId(null);
                    handleEditClass(classToEdit);
                  }}
                  disabled={Boolean(actionLoading)}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                  Edit
                </button>
                {managedClass.is_active !== false ? (
                  <button
                    type="button"
                    onClick={() => {
                      const classToArchive = managedClass;
                      setManagedClassId(null);
                      handleArchiveClass(classToArchive);
                    }}
                    disabled={Boolean(actionLoading)}
                    className="inline-flex items-center gap-2 rounded-lg border border-red-100 bg-white px-3 py-2 text-sm font-medium text-[#9e263b] hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Archive className="h-4 w-4" />
                    Archive
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const classToRestore = managedClass;
                      setManagedClassId(null);
                      handleRestoreClass(classToRestore);
                    }}
                    disabled={Boolean(actionLoading)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#154d78]/20 bg-white px-3 py-2 text-sm font-medium text-[#154d78] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Restore
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setManagedClassId(null)}
                disabled={Boolean(actionLoading)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 hover:bg-white disabled:opacity-50 cursor-pointer"
              >
                Done
              </button>
            </footer>
          </section>
        </div>
      )}

      {transferSourceClass && isAdmin && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-950/50 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget && !transferLoading) {
              setTransferSourceClass(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="transfer-members-title"
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[#154d78]">
                  Class transfer
                </p>
                <h2
                  id="transfer-members-title"
                  className="mt-1 text-lg font-semibold text-gray-900"
                >
                  Move members from {transferSourceClass.name}
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  Source class #{transferSourceClass.id}; attendance history will remain unchanged.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferSourceClass(null)}
                disabled={transferLoading}
                aria-label="Close class transfer"
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <Select
                label="Empty destination class"
                required
                value={transferTargetClassId}
                onChange={(event) =>
                  setTransferTargetClassId(event.target.value)
                }
                disabled={availableTransferTargets.length === 0 || transferLoading}
                placeholder={
                  availableTransferTargets.length
                    ? "Choose a destination"
                    : "No empty active classes available"
                }
                options={availableTransferTargets.map((classItem) => ({
                  value: classItem.id,
                  label: `Class #${classItem.id} — ${classItem.name}`,
                }))}
              />

              {availableTransferTargets.length === 0 && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  The destination must be active, have no enrolled members, and have no assigned teacher.
                </p>
              )}

              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-gray-800">
                  Select members
                </p>
                <span className="rounded-full bg-[#154d78]/10 px-3 py-1 text-xs font-semibold text-[#154d78]">
                  {transferMemberIds.length} selected
                </span>
              </div>

              {transferLoading && transferRoster.length === 0 ? (
                <p className="rounded-lg bg-gray-50 px-3 py-5 text-center text-sm text-gray-500">
                  Loading source roster...
                </p>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {transferRoster.map((enrollment) => {
                    const member = enrollment.member;
                    const memberId = String(member.id);
                    const checked = transferMemberIds.includes(memberId);
                    return (
                      <label
                        key={enrollment.id}
                        className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${
                          checked
                            ? "border-[#154d78]/40 bg-blue-50"
                            : "border-gray-200 bg-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) =>
                            setTransferMemberIds((current) =>
                              event.target.checked
                                ? [...current, memberId]
                                : current.filter((id) => id !== memberId),
                            )
                          }
                          className="h-4 w-4 rounded accent-[#154d78]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-gray-900">
                            {memberName(member)}
                          </span>
                          <span className="mt-0.5 block text-xs text-gray-500">
                            {member.category || "Category unavailable"}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                  {!transferLoading && transferRoster.length === 0 && (
                    <p className="rounded-lg bg-gray-50 px-3 py-5 text-center text-sm text-gray-500">
                      No active members are enrolled in this class.
                    </p>
                  )}
                </div>
              )}

              {(transferSourceClass.teachers || []).length > 0 && (
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 p-3">
                  <input
                    type="checkbox"
                    checked={transferTeacher}
                    onChange={(event) =>
                      setTransferTeacher(event.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 rounded accent-[#154d78]"
                  />
                  <span className="text-sm text-gray-700">
                    Also move teacher:{" "}
                    <span className="font-semibold">
                      {transferSourceClass.teachers
                        .map((teacher) => teacher.name)
                        .join(", ")}
                    </span>
                  </span>
                </label>
              )}
            </div>

            <footer className="flex flex-col-reverse gap-2 border-t border-gray-100 bg-gray-50 px-5 py-4 sm:flex-row sm:justify-end">
              {transferTargetClass && transferMemberIds.length > 0 && (
                <p className="mr-auto self-center text-xs text-gray-600">
                  Confirm: move {transferMemberIds.length} member(s) from class #
                  {transferSourceClass.id} to class #{transferTargetClass.id}
                  {transferTeacher ? ", including the teacher" : ""}. Historical
                  attendance remains unchanged.
                </p>
              )}
              <button
                type="button"
                onClick={() => setTransferSourceClass(null)}
                disabled={transferLoading}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleTransferMembers}
                disabled={
                  transferLoading ||
                  transferMemberIds.length === 0 ||
                  !transferTargetClassId
                }
                className="rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {transferLoading ? "Transferring..." : "Transfer selected"}
              </button>
            </footer>
          </section>
        </div>
      )}

      {enrollmentClass && isAdmin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/50 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (
              event.target === event.currentTarget &&
              !actionLoading
            ) {
              setEnrollmentClass(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="enroll-members-title"
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4 sm:px-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[#154d78]">
                  Sunday School class
                </p>
                <h2
                  id="enroll-members-title"
                  className="mt-1 text-lg font-semibold text-gray-900"
                >
                  Add members to {enrollmentClass.name}
                </h2>
                <p className="mt-1 text-sm text-gray-500">
                  Search the member list and select everyone you want to enroll.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnrollmentClass(null)}
                disabled={Boolean(actionLoading)}
                aria-label="Close member selection"
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-gray-600">
                  {filteredEnrollmentMembers.length} available{" "}
                  {filteredEnrollmentMembers.length === 1 ? "member" : "members"}
                </p>
                <span className="rounded-full bg-[#154d78]/10 px-3 py-1 text-xs font-semibold text-[#154d78]">
                  {selectedForEnrollment.length} selected
                </span>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  type="search"
                  autoFocus
                  value={
                    enrollmentClassId
                      ? memberSearchByClass[enrollmentClassId] || ""
                      : ""
                  }
                  onChange={(event) =>
                    setMemberSearchByClass((current) => ({
                      ...current,
                      [enrollmentClass.id]: event.target.value,
                    }))
                  }
                  placeholder="Search by name or email"
                  className="w-full rounded-xl border border-gray-200 bg-gray-50 py-3 pl-10 pr-3 text-sm outline-none transition focus:border-[#154d78] focus:bg-white focus:ring-2 focus:ring-[#154d78]/10"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-gray-600">
                  <input
                    type="checkbox"
                    checked={allVisibleEnrollmentMembersSelected}
                    onChange={(event) => {
                      const visibleIds = filteredEnrollmentMembers.map(
                        (member) => String(member.id),
                      );

                      setSelectedMembers((current) => {
                        const existing =
                          current[enrollmentClass.id] || [];

                        return {
                          ...current,
                          [enrollmentClass.id]: event.target.checked
                            ? [...new Set([...existing, ...visibleIds])]
                            : existing.filter(
                                (id) => !visibleIds.includes(id),
                              ),
                        };
                      });
                    }}
                    className="h-4 w-4 rounded accent-[#154d78]"
                  />
                  Select all shown
                </label>
                {selectedForEnrollment.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedMembers((current) => ({
                        ...current,
                        [enrollmentClass.id]: [],
                      }))
                    }
                    className="text-sm font-medium text-[#9e263b] hover:underline cursor-pointer"
                  >
                    Clear selection
                  </button>
                )}
              </div>

              {filteredEnrollmentMembers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 px-4 py-10 text-center">
                  <Users className="mx-auto h-8 w-8 text-gray-400" />
                  <p className="mt-2 text-sm font-medium text-gray-700">
                    {availableEnrollmentMembers.length === 0
                      ? "No eligible members available for enrolment."
                      : "No members match your search."}
                  </p>
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {filteredEnrollmentMembers.map((member) => {
                    const memberId = String(member.id);
                    const isSelected =
                      selectedForEnrollment.includes(memberId);
                    const name = memberName(member);
                    const initials = name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0])
                      .join("")
                      .toUpperCase();
                    return (
                      <label
                        key={member.id}
                        className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                          isSelected
                            ? "border-[#154d78]/40 bg-blue-50 shadow-sm"
                            : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(event) =>
                            setSelectedMembers((current) => {
                              const existing =
                                current[enrollmentClass.id] || [];

                              return {
                                ...current,
                                [enrollmentClass.id]: event.target.checked
                                  ? [...existing, memberId]
                                  : existing.filter((id) => id !== memberId),
                              };
                            })
                          }
                          className="h-4 w-4 shrink-0 rounded accent-[#154d78]"
                        />
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#154d78]/10 text-xs font-semibold text-[#154d78]">
                          {initials || "?"}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-gray-900">
                            {name}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-gray-500">
                            {member.email || member.category || "Member"}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <footer className="flex flex-col-reverse gap-2 border-t border-gray-100 bg-gray-50 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
              <button
                type="button"
                onClick={() => setEnrollmentClass(null)}
                disabled={Boolean(actionLoading)}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleEnrollment(enrollmentClass)}
                disabled={
                  selectedForEnrollment.length === 0 ||
                  Boolean(actionLoading)
                }
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#154d78] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#103d60] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <UserPlus className="h-4 w-4" />
                {actionLoading === `member-${enrollmentClass.id}`
                  ? "Adding members..."
                  : `Add ${selectedForEnrollment.length} member${
                      selectedForEnrollment.length === 1 ? "" : "s"
                    } to class`}
              </button>
            </footer>
          </section>
        </div>
      )}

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
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-gray-700 cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={Boolean(actionLoading)}
                className="rounded-lg bg-[#154d78] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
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

      {rosterModalClass &&
        createPortal(
          <div className="fixed inset-0 z-[65] flex items-end justify-center sm:items-center sm:p-4">
            <button
              type="button"
              onClick={closeRosterModal}
              aria-label="Close class roster"
              className="absolute inset-0 bg-gray-950/50 cursor-pointer"
            />
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="class-roster-dialog-title"
              onKeyDown={trapRosterDialogFocus}
              className="relative flex h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:h-auto sm:max-h-[85vh] sm:max-w-2xl sm:rounded-2xl"
            >
              <header className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-5 sm:px-6">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#154d78]/10 text-[#154d78]">
                    <Users className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#154d78]">
                      Class roster
                    </p>
                    <h2
                      id="class-roster-dialog-title"
                      className="mt-1 truncate text-lg font-semibold text-gray-900"
                    >
                      {rosterModalClass.name}
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                      {rosterModalMemberCount} enrolled members
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeRosterModal}
                  aria-label="Close class roster"
                  className="rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#154d78] cursor-pointer"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </header>

              <div className="border-b border-gray-100 px-5 py-4 sm:px-6">
                <label
                  htmlFor="class-roster-search"
                  className="sr-only"
                >
                  Search class members
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                    aria-hidden="true"
                  />
                  <input
                    ref={rosterSearchInputRef}
                    id="class-roster-search"
                    type="search"
                    value={rosterSearch}
                    onChange={(event) => setRosterSearch(event.target.value)}
                    placeholder="Search by name"
                    className="h-11 w-full rounded-lg border border-gray-300 bg-white pl-10 pr-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-[#154d78] focus:ring-2 focus:ring-[#154d78]/15"
                  />
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3 sm:px-6">
                {rosterLoadingId === rosterModalClass.id ? (
                  <div
                    className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500"
                    role="status"
                  >
                    <RefreshCw
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Loading class members...
                  </div>
                ) : rosterModalError ? (
                  <InlineLoadError
                    title="Class members couldn't be loaded"
                    message={rosterModalError}
                    onRetry={retryRosterModal}
                    isRetrying={rosterLoadingId === rosterModalClass.id}
                  />
                ) : rosterModalMembers.length === 0 ? (
                  <div className="py-12 text-center">
                    <Users className="mx-auto h-8 w-8 text-gray-300" aria-hidden="true" />
                    <p className="mt-3 text-sm font-medium text-gray-700">
                      No members are currently enrolled.
                    </p>
                  </div>
                ) : filteredRosterMembers.length === 0 ? (
                  <p className="py-10 text-center text-sm text-gray-500">
                    No members match "{rosterSearch}".
                  </p>
                ) : (
                  <ul className="divide-y divide-gray-100" aria-live="polite">
                    {filteredRosterMembers.map((enrollment) => (
                      <li
                        key={enrollment.id}
                        className="flex items-center justify-between gap-4 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-sm font-semibold text-gray-600">
                            {memberName(enrollment.member)
                              .split(" ")
                              .slice(0, 2)
                              .map((part) => part[0])
                              .join("")
                              .toUpperCase()}
                          </span>
                          <span className="truncate text-sm font-medium text-gray-900">
                            {memberName(enrollment.member)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <footer className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500 sm:px-6">
                {rosterModalMembers.length > 0
                  ? `Showing ${filteredRosterMembers.length} of ${rosterModalMembers.length} members`
                  : "Membership changes are managed by the Super Admin."}
              </footer>
            </section>
          </div>,
          document.body,
        )}
    </div>
  );
}



