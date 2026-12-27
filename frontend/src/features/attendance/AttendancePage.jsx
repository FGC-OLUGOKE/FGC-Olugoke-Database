import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import ConfirmDialog from "../../components/ui/ConfirmDialog";
import InlineLoadError from "../../components/ui/InlineLoadError";
import LoadingState from "../../components/ui/LoadingState";
import { useToast } from "../../components/ui/ToastProvider";
import { apiErrorMessage, clearGetCache, getCached } from "../../lib/apiClient";
import { getScopedMembers } from "../../lib/permissions";
import { useAuth } from "../auth/AuthContext";
import { getMembers } from "../members/api";
import AttendanceNavigation from "./component/AttendanceNavigation";
import {
  createAttendanceSession,
  getAttendanceHistory,
  submitAttendanceSession,
  updateAttendanceSession,
} from "./api";
import AttendanceLanding from "./component/AttendanceLanding";
import AttendanceSessionView from "./component/AttendanceSessionView";
import { ATTENDANCE_TYPES } from "./attendanceConstants";
import {
  isScheduledTypeAvailable,
  labelForType,
  memberName,
  today,
} from "./attendanceUtils";

function getPresentMemberIds(attendance = {}) {
  return Object.entries(attendance)
    .filter(([, status]) => status === "present")
    .map(([memberId]) => memberId);
}

export default function AttendancePage() {
  const toast = useToast();
  const { user } = useAuth();
  const canManageAttendance = user?.role === "super_admin";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [members, setMembers] = useState(() => getCached("/members/") || []);
  const [selectedType, setSelectedType] = useState(null);
  const [checkpoint, setCheckpoint] = useState("pre-sermon");
  const [date, setDate] = useState(today);
  const [attendance, setAttendance] = useState({});
  const [inheritedPreSermonPresentIds, setInheritedPreSermonPresentIds] =
    useState([]);
  const [unregistered, setUnregistered] = useState([]);
  const [newAttendee, setNewAttendee] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isHistoryLoaded, setIsHistoryLoaded] = useState(false);
  const [historyLoadError, setHistoryLoadError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [savedSessions, setSavedSessions] = useState([]);
  const [editingSessionId, setEditingSessionId] = useState(null);
  const [sessionStatus, setSessionStatus] = useState("draft");
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const editId = searchParams.get("edit");
  const editSession = savedSessions.find((item) => String(item.id) === String(editId));
  const editBlocked = Boolean(
    editId &&
      savedSessions.length &&
      (!editSession || editSession.status === "submitted" || editSession.status === "locked"),
  );
  const pageError = editBlocked ? "This attendance session is submitted or unavailable and cannot be edited." : "";

  useEffect(() => {
    let mounted = true;

    Promise.all([getMembers().catch(() => null), getAttendanceHistory()])
      .then(([memberData, attendanceSessions]) => {
        if (!mounted) return;
        if (Array.isArray(memberData) && memberData.length) setMembers(memberData);
        if (Array.isArray(attendanceSessions)) setSavedSessions(attendanceSessions);
      })
      .catch((error) => {
        if (mounted) {
          setHistoryLoadError(
            apiErrorMessage(
              error,
              "Attendance history could not be loaded. Local records are still available.",
            ),
          );
        }
      })
      .finally(() => {
        if (mounted) {
          setIsLoading(false);
          setIsHistoryLoaded(true);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  async function reloadHistory() {
    setIsLoading(true);

    try {
      const attendanceSessions = await getAttendanceHistory();
      if (Array.isArray(attendanceSessions)) setSavedSessions(attendanceSessions);
      setHistoryLoadError("");
    } catch (error) {
      setHistoryLoadError(
        apiErrorMessage(
          error,
          "Attendance history could not be loaded. Local records are still available.",
        ),
      );
    } finally {
      setIsLoading(false);
      setIsHistoryLoaded(true);
    }
  }

  useEffect(() => {
    if (!editId || !savedSessions.length) return;

    const session = editSession;
    if (!session || session.status === "submitted" || session.status === "locked") {
      return;
    }

    const sessionDate = session.date || today();
    const preSermonSession =
      session.type === "sunday-service" &&
      session.checkpoint === "post-sermon"
        ? savedSessions.find(
            (item) =>
              item.type === "sunday-service" &&
              (item.checkpoint || "single") === "pre-sermon" &&
              item.date === sessionDate,
          )
        : null;
    const inheritedPresentIds = getPresentMemberIds(
      preSermonSession?.attendance,
    );

    const frame = requestAnimationFrame(() => {
      setSelectedType(session.type);
      setCheckpoint(session.checkpoint || "single");
      setDate(sessionDate);
      setAttendance(session.attendance || {});
      setInheritedPreSermonPresentIds(inheritedPresentIds);
      setUnregistered(session.unregisteredAttendees || []);
      setEditingSessionId(session.id);
      setSessionStatus(session.status || "saved");
    });

    return () => cancelAnimationFrame(frame);
  }, [editId, editSession, savedSessions]);

  const scopedMembers = useMemo(() => getScopedMembers(user, members), [members, user]);

  const inheritedPreSermonIdSet = useMemo(
    () => new Set(inheritedPreSermonPresentIds),
    [inheritedPreSermonPresentIds],
  );

  const visibleMembers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return scopedMembers
      .filter((member) => !categoryFilter || member.category === categoryFilter)
      .filter(
        (member) =>
          selectedType !== "sunday-service" ||
          checkpoint !== "post-sermon" ||
          !inheritedPreSermonIdSet.has(String(member.id)),
      )
      .filter((member) => memberName(member).toLowerCase().includes(query))
      .sort((a, b) => {
        if (sortBy === "status") {
          return (attendance[b.id] || "absent").localeCompare(attendance[a.id] || "absent");
        }
        return memberName(a).localeCompare(memberName(b));
      });
  }, [
    attendance,
    categoryFilter,
    checkpoint,
    inheritedPreSermonIdSet,
    scopedMembers,
    search,
    selectedType,
    sortBy,
  ]);

  const attendanceForSession = useMemo(() => {
    if (
      selectedType !== "sunday-service" ||
      checkpoint !== "post-sermon" ||
      inheritedPreSermonIdSet.size === 0
    ) {
      return attendance;
    }

    const scopedMemberIds = new Set(
      scopedMembers.map((member) => String(member.id)),
    );
    const inheritedAttendance = Object.fromEntries(
      [...inheritedPreSermonIdSet]
        .filter((memberId) => scopedMemberIds.has(memberId))
        .map((memberId) => [memberId, "present"]),
    );

    return { ...attendance, ...inheritedAttendance };
  }, [
    attendance,
    checkpoint,
    inheritedPreSermonIdSet,
    scopedMembers,
    selectedType,
  ]);

  const totals = useMemo(() => {
    const presentMembers = scopedMembers.filter(
      (member) => attendanceForSession[member.id] === "present",
    ).length;
    const absentMembers = scopedMembers.filter(
      (member) => attendanceForSession[member.id] === "absent",
    ).length;
    const notRecordedMembers =
      scopedMembers.length - presentMembers - absentMembers;

    return {
      total: scopedMembers.length + unregistered.length,
      present: presentMembers + unregistered.length,
      absent: absentMembers,
      notRecorded: notRecordedMembers,
    };
  }, [attendanceForSession, scopedMembers, unregistered.length]);

  async function openType(typeId) {
    if (!isHistoryLoaded) {
      toast.warning("Attendance history is still loading. Please try again shortly.");
      return;
    }

    let currentSessions = savedSessions;
    if (historyLoadError) {
      try {
        clearGetCache();
        currentSessions = await getAttendanceHistory();
        setSavedSessions(currentSessions);
        setHistoryLoadError("");
      } catch (error) {
        setHistoryLoadError(
          apiErrorMessage(error, "Attendance history could not be refreshed."),
        );
        return;
      }
    }

    const initialCheckpoint =
      typeId === "sunday-service" ? "pre-sermon" : "single";
    const existingSession = currentSessions.find(
      (session) =>
        session.type === typeId &&
        (session.checkpoint || "single") === initialCheckpoint &&
        session.date === today(),
    );

    setSelectedType(typeId);
    setCheckpoint(initialCheckpoint);
    setDate(today());
    setAttendance(existingSession?.attendance || {});
    setInheritedPreSermonPresentIds([]);
    setUnregistered(existingSession?.unregisteredAttendees || []);
    setSearch("");
    setCategoryFilter("");
    setEditingSessionId(existingSession?.id || null);
    setSessionStatus(existingSession?.status || "draft");
  }

  function returnToAttendanceLanding() {
    navigate("/attendance", { replace: true });
    setSelectedType(null);
    setCheckpoint("pre-sermon");
    setDate(today());
    setAttendance({});
    setInheritedPreSermonPresentIds([]);
    setUnregistered([]);
    setNewAttendee("");
    setSearch("");
    setCategoryFilter("");
    setEditingSessionId(null);
    setSessionStatus("draft");
  }

  function changeCheckpoint(nextCheckpoint) {
    const existingSession = savedSessions.find(
      (session) =>
        session.type === "sunday-service" &&
        (session.checkpoint || "single") === nextCheckpoint &&
        session.date === date,
    );
    const preSermonSession = savedSessions.find(
      (session) =>
        session.type === "sunday-service" &&
        (session.checkpoint || "single") === "pre-sermon" &&
        session.date === date,
    );
    const preSermonAttendance =
      checkpoint === "pre-sermon"
        ? attendance
        : preSermonSession?.attendance;

    setCheckpoint(nextCheckpoint);
    setInheritedPreSermonPresentIds(
      nextCheckpoint === "post-sermon"
        ? getPresentMemberIds(preSermonAttendance)
        : [],
    );
    setAttendance(existingSession?.attendance || {});
    setUnregistered(existingSession?.unregisteredAttendees || []);
    setEditingSessionId(existingSession?.id || null);
    setSessionStatus(existingSession?.status || "draft");
  }

  function setMemberStatus(memberId, status) {
    setAttendance((current) => {
      const next = { ...current };
      next[memberId] = status;
      return next;
    });
  }

  function addUnregistered() {
    const name = newAttendee.trim();
    if (!name) return;
    setUnregistered((current) => [...current, { id: `unregistered-${Date.now()}`, name, status: "present" }]);
    setNewAttendee("");
  }

  function requestSaveAttendance() {
    if (!selectedType || isSaving) return;

    if (!isHistoryLoaded) {
      toast.warning("Attendance history is still loading. Please try again shortly.");
      return;
    }
    if (!editingSessionId && date !== today()) {
      toast.warning("New attendance sessions can only be recorded for today.");
      return;
    }

    if (
      !editingSessionId &&
      !editId &&
      !isScheduledTypeAvailable(selectedType)
    ) {
      toast.warning("This attendance session is only available on its scheduled day, from 6:00 AM Nigeria time.");
      return;
    }

    if (
      !editingSessionId &&
      !editId &&
      selectedType !== "special" &&
      date !== today()
    ) {
      toast.warning("New routine attendance sessions can only be created for today.");
      return;
    }

    if (sessionStatus === "submitted" || sessionStatus === "locked") {
      toast.warning("This session is locked. Reopen it from Sessions & history before editing.");
      return;
    }

    const duplicate = savedSessions.find(
      (session) =>
        String(session.id) !== String(editingSessionId || editId) &&
        session.type === selectedType &&
        (session.checkpoint || "single") === checkpoint &&
        session.date === date,
    );

    if (duplicate) {
      toast.warning("Attendance for this type, date, and checkpoint already exists.");
      return;
    }

    setIsConfirmOpen(true);
  }

  async function saveAttendance() {
    if (!selectedType || isSaving) return;
    setIsSaving(true);
    try {
      const payload = {
        type: selectedType,
        checkpoint,
        date,
        eventName: labelForType(selectedType, checkpoint),
        attendance: attendanceForSession,
        unregisteredAttendees: unregistered,
        totals,
      };
      const savedDraft = editingSessionId
        ? await updateAttendanceSession(editingSessionId, payload)
        : await createAttendanceSession(payload);

      setSavedSessions((current) => [
        savedDraft,
        ...current.filter((item) => String(item.id) !== String(savedDraft.id)),
      ]);
      setEditingSessionId(savedDraft.id);
      setSessionStatus(savedDraft.status);

      let submitted;
      try {
        submitted = await submitAttendanceSession(savedDraft.id);
      } catch (error) {
        setIsConfirmOpen(false);
        toast.apiError(
          error,
          "Attendance was saved as a draft, but could not be submitted. You can retry.",
        );
        return;
      }

      setSavedSessions((current) => [
        submitted,
        ...current.filter((item) => String(item.id) !== String(submitted.id)),
      ]);
      setIsConfirmOpen(false);
      setSessionStatus(submitted.status);
      toast.success("Attendance submitted and locked.");
      navigate("/attendance/sessions");
    } catch (error) {
      toast.apiError(
        error,
        "Attendance could not be submitted. Check the session status before retrying.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function saveDraft() {
    if (!selectedType || isSaving) return;

    if (sessionStatus === "submitted" || sessionStatus === "locked") {
      toast.warning("This session is locked. Reopen it from Sessions & history before editing.");
      return;
    }

    if (!isHistoryLoaded) {
      toast.warning("Attendance history is still loading. Please try again shortly.");
      return;
    }
    if (!editingSessionId && date !== today()) {
      toast.warning("New attendance sessions can only be saved for today.");
      return;
    }
    if (
      !editingSessionId &&
      !isScheduledTypeAvailable(selectedType)
    ) {
      toast.warning("This attendance session is only available on its scheduled day, from 6:00 AM Nigeria time.");
      return;
    }
    setIsSaving(true);
    try {
      const payload = {
        type: selectedType,
        checkpoint,
        date,
        eventName: labelForType(selectedType, checkpoint),
        attendance: attendanceForSession,
        unregisteredAttendees: unregistered,
        totals,
      };
      const saved = editingSessionId
        ? await updateAttendanceSession(editingSessionId, payload)
        : await createAttendanceSession(payload);
      setSavedSessions((current) => [saved, ...current.filter((item) => String(item.id) !== String(saved.id))]);
      toast.success("Draft saved. You can continue it from Sessions & history.");
      navigate("/attendance/sessions");
    } catch (error) {
      toast.apiError(error, "Attendance draft could not be saved.");
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading && editId) {
    return <LoadingState label="Loading attendance..." />;
  }

  if (!canManageAttendance) {
    return (
      <Feedback>
        You have read-only access to attendance. Only Super Admin can record or edit attendance.
      </Feedback>
    );
  }

  if (!selectedType) {
    return (
      <>
        <AttendanceNavigation onRecordClick={returnToAttendanceLanding} />
        {historyLoadError && (
          <InlineLoadError
            title="Attendance history is unavailable"
            message={historyLoadError}
            onRetry={reloadHistory}
            isRetrying={isLoading}
          />
        )}
        <AttendanceLanding
          attendanceTypes={ATTENDANCE_TYPES}
          onSelectType={openType}
        />
        {pageError && <Feedback>{pageError}</Feedback>}
      </>
    );
  }

  const type = ATTENDANCE_TYPES.find((item) => item.id === selectedType);

  return (
    <>
      {historyLoadError && (
        <InlineLoadError
          title="Attendance history is unavailable"
          message={historyLoadError}
          onRetry={reloadHistory}
          isRetrying={isLoading}
        />
      )}
      <AttendanceSessionView
        type={type}
        checkpoint={checkpoint}
        date={date}
        onDateChange={setDate}
        onBack={returnToAttendanceLanding}
        onCheckpointChange={changeCheckpoint}
        totals={totals}
        visibleMembers={visibleMembers}
        attendance={attendance}
        search={search}
        onSearchChange={setSearch}
        sortBy={sortBy}
        onSortChange={setSortBy}
        categoryFilter={categoryFilter}
        onCategoryFilterChange={setCategoryFilter}
        onStatusChange={setMemberStatus}
        newAttendee={newAttendee}
        onNewAttendeeChange={setNewAttendee}
        onAddUnregistered={addUnregistered}
        unregistered={unregistered}
        onRemoveUnregistered={(id) => setUnregistered((current) => current.filter((attendee) => attendee.id !== id))}
        onSave={requestSaveAttendance}
        onSaveDraft={saveDraft}
        isSaving={isSaving}
        sessionStatus={editingSessionId ? sessionStatus : "not_saved"}
        reopenedUntil={editSession?.reopened_until}
        dateLocked={Boolean(editingSessionId)}
      />
      {pageError && <Feedback>{pageError}</Feedback>}
      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Submit and lock this attendance?"
        description={`This will submit ${totals.present} present and ${totals.absent} absent for ${labelForType(selectedType, checkpoint)} on ${date}. You will need to reopen the session to make changes.`}
        confirmLabel="Submit & lock"
        confirmVariant="primary"
        loadingLabel="Saving..."
        isLoading={isSaving}
        onConfirm={saveAttendance}
        onCancel={() => setIsConfirmOpen(false)}
      />
    </>
  );
}

function Feedback({ children }) {
  return <div className="mt-4 rounded-lg border border-[#9e263b]/20 bg-[#9e263b]/5 px-4 py-3 text-sm text-[#9e263b]">{children}</div>;
}
