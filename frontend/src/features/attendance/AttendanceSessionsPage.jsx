import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronRight, History, LockKeyhole, Pencil } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";

import ConfirmDialog from "../../components/ui/ConfirmDialog";
import InlineLoadError from "../../components/ui/InlineLoadError";
import LoadingState from "../../components/ui/LoadingState";
import Select from "../../components/ui/Select";
import { apiErrorMessage } from "../../lib/apiClient";
import { exportToCsv, exportToExcel, printReport } from "../../lib/exportUtils";
import { useToast } from "../../components/ui/ToastProvider";
import { useAuth } from "../auth/AuthContext";
import { getSundaySchoolSessions } from "../sunday-school/api";
import {
  getAttendanceHistory,
  reopenAttendanceSession,
  submitAttendanceSession,
} from "./api";
import { labelForType } from "./attendanceUtils";
import AttendanceNavigation from "./component/AttendanceNavigation";
import AttendanceExportMenu from "./component/AttendanceExportMenu";

const TYPES = [
  { value: "sunday-service", label: "Sunday Service" },
  { value: "bible-study", label: "Bible Study" },
  { value: "prayer-meeting", label: "Prayer Meeting" },
  { value: "special", label: "Special Programme" },
  { value: "sunday-school", label: "Sunday School" },
];

function statusLabel(status) {
  if (status === "locked") return "Locked";
  if (status === "submitted") return "Submitted";
  if (status === "reopened") return "Reopened";
  if (status === "draft") return "Draft";
  return "Open";
}

function statusStyle(status) {
  if (status === "locked" || status === "submitted") return "bg-emerald-50 text-emerald-700";
  if (status === "draft" || status === "open") return "bg-amber-50 text-amber-700";
  return "bg-purple-50 text-purple-700";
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

function formatLagosTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleTimeString("en-NG", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
}

function toSundaySchoolItem(session) {
  const entries = Array.isArray(session.entries) ? session.entries : [];
  const guests = Array.isArray(session.guests) ? session.guests : [];
  const present = entries.filter((entry) => entry.status === "present").length;
  const absent = entries.filter((entry) => entry.status === "absent").length;
  return {
    ...session,
    category: "sunday-school",
    type: "sunday-school",
    eventName: session.class_name || "Sunday School",
    checkpoint: "",
    totals: {
      total: entries.length + guests.length,
      marked: present + absent,
      present,
      absent,
    },
  };
}

export default function AttendanceSessionsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const { user } = useAuth();
  const canManageAttendance = user?.role === "super_admin";
  const [sessions, setSessions] = useState([]);
  const [typeFilter, setTypeFilter] = useState(() => {
    const requestedType = searchParams.get("type");
    return TYPES.some((type) => type.value === requestedType) ? requestedType : "";
  });
  const [statusFilter, setStatusFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sort, setSort] = useState("newest");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [pendingSubmit, setPendingSubmit] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingReopen, setPendingReopen] = useState(null);
  const [reopenDurationHours, setReopenDurationHours] = useState("4");
  const [isReopening, setIsReopening] = useState(false);

  const loadSessions = useCallback(async () => {
    try {
      const [attendanceResult, sundaySchoolResult] = await Promise.allSettled([
        getAttendanceHistory(),
        getSundaySchoolSessions(),
      ]);
      const errors = [];
      let generalSessions = [];
      let classSessions = [];

      if (attendanceResult.status === "fulfilled") {
        generalSessions = Array.isArray(attendanceResult.value)
          ? attendanceResult.value.map((session) => ({
              ...session,
              category: "attendance",
            }))
          : [];
      } else {
        errors.push(
          apiErrorMessage(
            attendanceResult.reason,
            "General attendance sessions could not be loaded.",
          ),
        );
      }

      if (sundaySchoolResult.status === "fulfilled") {
        classSessions = Array.isArray(sundaySchoolResult.value)
          ? sundaySchoolResult.value.map(toSundaySchoolItem)
          : [];
      } else {
        errors.push(
          apiErrorMessage(
            sundaySchoolResult.reason,
            "Sunday School sessions could not be loaded.",
          ),
        );
      }

      setSessions([...generalSessions, ...classSessions]);
      setLoadError([...new Set(errors)].join(" "));
    } catch (error) {
      setLoadError(
        apiErrorMessage(error, "Attendance sessions could not be loaded."),
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  function retryLoadSessions() {
    setIsLoading(true);
    loadSessions();
  }

  const visibleSessions = useMemo(() => sessions
    .filter((session) => !typeFilter || session.type === typeFilter)
    .filter((session) => !statusFilter || session.status === statusFilter)
    .filter((session) => !fromDate || session.date >= fromDate)
    .filter((session) => !toDate || session.date <= toDate)
    .sort((a, b) => sort === "oldest"
      ? new Date(a.date) - new Date(b.date)
      : new Date(b.date) - new Date(a.date)), [
    fromDate,
    sessions,
    sort,
    statusFilter,
    toDate,
    typeFilter,
  ]);

  const exportColumns = ["Date", "Attendance type", "Status", "Members / marked", "Present", "Absent", "Guests"];
  const exportRows = visibleSessions.map((session) => [
    session.date,
    session.eventName || labelForType(session.type, session.checkpoint),
    statusLabel(session.status),
    session.category === "sunday-school"
      ? session.totals?.marked ?? 0
      : session.totals?.total ?? 0,
    session.totals?.present ?? 0,
    session.totals?.absent ?? 0,
    Array.isArray(session.guests) ? session.guests.length : 0,
  ]);

  function exportSessions() {
    const title = "Attendance Sessions & History";
    exportToExcel([{
      name: "Attendance",
      reportName: title,
      columns: exportColumns,
      rows: exportRows,
    }], "attendance-sessions-history.xlsx");
  }

  function updateSession(updated) {
    setSessions((current) => current.map((session) => (
      session.id === updated.id && session.category === "attendance"
        ? { ...updated, category: "attendance" }
        : session
    )));
  }

  async function confirmSubmit() {
    if (!pendingSubmit) return;
    setIsSubmitting(true);
    try {
      updateSession(await submitAttendanceSession(pendingSubmit.id));
      setPendingSubmit(null);
      toast.success("Attendance session submitted and locked.");
    } catch (error) {
      toast.apiError(error, "This attendance session could not be submitted.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function confirmReopen() {
    if (!pendingReopen) return;
    setIsReopening(true);
    try {
      updateSession(await reopenAttendanceSession(
        pendingReopen.id,
        Number(reopenDurationHours),
      ));
      setPendingReopen(null);
      toast.success(`Attendance reopened for ${reopenDurationHours} hour(s).`);
    } catch (error) {
      toast.apiError(error, "This attendance session could not be reopened.");
    } finally {
      setIsReopening(false);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <AttendanceNavigation />
        <LoadingState label="Loading attendance sessions..." />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AttendanceNavigation />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[#154d78]" />
            <h1 className="text-2xl font-semibold text-gray-900">Sessions &amp; history</h1>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            Review, continue, and export attendance from every service and Sunday School class.
          </p>
        </div>
        <AttendanceExportMenu
          onExcel={exportSessions}
          onCsv={() => exportToCsv(exportColumns, exportRows, "attendance-sessions-history.csv")}
          onPdf={() => printReport({ title: "Attendance Sessions & History", columns: exportColumns, rows: exportRows })}
          disabled={visibleSessions.length === 0}
        />
      </div>

      {loadError && (
        <InlineLoadError
          title="Some attendance sessions are unavailable"
          message={loadError}
          onRetry={retryLoadSessions}
          isRetrying={isLoading}
        />
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select
          label="Attendance type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          placeholder="All types"
          options={TYPES}
        />
        <Select
          label="Session status"
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          placeholder="All statuses"
          options={[
            { value: "draft", label: "Draft" },
            { value: "open", label: "Open" },
            { value: "reopened", label: "Reopened" },
            { value: "submitted", label: "Submitted" },
            { value: "locked", label: "Locked" },
          ]}
        />
        <label className="block text-sm font-medium text-gray-700">
          From date
          <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-gray-300 px-3 text-sm" />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          To date
          <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="mt-1 block h-10 w-full rounded-lg border border-gray-300 px-3 text-sm" />
        </label>
        <Select
          label="Sort sessions"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
          options={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
          ]}
        />
      </div>

      <div className="flex items-center justify-between text-sm text-gray-500">
        <p>{visibleSessions.length} {visibleSessions.length === 1 ? "session" : "sessions"}</p>
        {(typeFilter || statusFilter || fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setTypeFilter("");
              setStatusFilter("");
              setFromDate("");
              setToDate("");
            }}
            className="font-semibold text-[#154d78] hover:underline cursor-pointer"
          >
            Clear filters
          </button>
        )}
      </div>

      {visibleSessions.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
          No attendance sessions match these filters.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {visibleSessions.map((session) => (
            <SessionCard
              key={`${session.category}-${session.id}`}
              session={session}
              canManageAttendance={canManageAttendance}
              onView={() => navigate(session.category === "sunday-school"
                ? `/sunday-school/sessions/${encodeURIComponent(session.id)}`
                : `/attendance/history/${encodeURIComponent(session.id)}`)}
              onEdit={() => navigate(`/attendance?edit=${encodeURIComponent(session.id)}`)}
              onSubmit={() => setPendingSubmit(session)}
              onReopen={() => setPendingReopen(session)}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingSubmit)}
        title="Submit and lock this session?"
        description="Submitted attendance cannot be edited. Confirm that the recorded totals are final."
        confirmLabel="Submit & lock"
        confirmVariant="primary"
        isLoading={isSubmitting}
        onConfirm={confirmSubmit}
        onCancel={() => setPendingSubmit(null)}
      />
      <ConfirmDialog
        isOpen={Boolean(pendingReopen)}
        title="Reopen this attendance session?"
        description={`This will allow attendance edits for ${reopenDurationHours} hour(s), then lock the session again.`}
        confirmLabel={`Reopen for ${reopenDurationHours}h`}
        confirmVariant="primary"
        isLoading={isReopening}
        onConfirm={confirmReopen}
        onCancel={() => setPendingReopen(null)}
      >
        <div className="mt-4">
          <Select
            label="Reopen duration"
            value={reopenDurationHours}
            onChange={(event) => setReopenDurationHours(event.target.value)}
            options={[
              { value: "1", label: "1 hour" },
              { value: "4", label: "4 hours (recommended)" },
              { value: "24", label: "24 hours" },
            ]}
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}

function SessionCard({ session, canManageAttendance, onView, onEdit, onSubmit, onReopen }) {
  const isSundaySchool = session.category === "sunday-school";
  const isSubmitted = session.status === "submitted" || session.status === "locked";
  const isEditable = session.status === "draft" || session.status === "reopened";

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-semibold text-gray-900">
            {session.eventName || labelForType(session.type, session.checkpoint)}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-gray-500">
            <CalendarDays className="h-4 w-4" />
            {formatDate(session.date)}
          </p>
          {session.status === "reopened" && session.reopened_until && (
            <p className="mt-1 text-xs font-medium text-purple-700">
              Editing closes at {formatLagosTime(session.reopened_until)} Nigeria time
            </p>
          )}
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle(session.status)}`}>
          {statusLabel(session.status)}
        </span>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2">
        <Metric
          label={isSundaySchool ? "Marked" : "Total"}
          value={isSundaySchool ? session.totals?.marked ?? 0 : session.totals?.total ?? 0}
        />
        <Metric label="Present" value={session.totals?.present ?? 0} />
        <Metric label="Absent" value={session.totals?.absent ?? 0} />
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-4">
        <button type="button" onClick={onView} className="inline-flex items-center gap-1.5 rounded-lg bg-[#154d78] px-3 py-2 text-sm font-semibold text-white hover:bg-[#103d60] cursor-pointer">
          {isSundaySchool && !isSubmitted ? "Continue" : "View details"}
          <ChevronRight className="h-4 w-4" />
        </button>
        {canManageAttendance && !isSundaySchool && (
          isSubmitted ? (
            <button type="button" onClick={onReopen} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-700 hover:bg-amber-100 cursor-pointer">
              <LockKeyhole className="h-3.5 w-3.5" /> Reopen
            </button>
          ) : isEditable ? (
            <>
              <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer">
                <Pencil className="h-3.5 w-3.5" /> Continue draft
              </button>
              <button type="button" onClick={onSubmit} className="rounded-lg border border-[#154d78]/20 bg-[#154d78]/5 px-3 py-2 text-sm font-semibold text-[#154d78] hover:bg-[#154d78]/10 cursor-pointer">
                Submit &amp; lock
              </button>
            </>
          ) : (
            <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer">
              <Pencil className="h-3.5 w-3.5" /> Continue
            </button>
          )
        )}
      </div>
    </article>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2">
      <p className="text-lg font-semibold text-gray-900">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </div>
  );
}
