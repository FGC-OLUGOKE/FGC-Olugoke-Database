import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";

import InlineLoadError from "../../components/ui/InlineLoadError";
import LoadingState from "../../components/ui/LoadingState";
import SectionCard from "../../components/ui/SectionCard";
import { apiErrorMessage, getCached } from "../../lib/apiClient";
import { exportToCsv, exportToExcel, printReport } from "../../lib/exportUtils";
import { useToast } from "../../components/ui/ToastProvider";
import { getAttendanceHistory } from "./api";
import AttendanceHistoryPanel from "./component/AttendanceHistoryPanel";
import { labelForType } from "./attendanceUtils";
import { getMembers } from "../members/api";
import AttendanceNavigation from "./component/AttendanceNavigation";
import AttendanceExportMenu from "./component/AttendanceExportMenu";

function getExportRows(session, members) {
  const attendance = session.attendance || {};
  const memberRows = members.map((member) => {
    const status = attendance[member.id] || "not-recorded";
    const label = status === "not-recorded" || status === "not_recorded"
      ? "Not recorded"
      : `${status[0].toUpperCase()}${status.slice(1)}`;
    return [`${member.firstName || ""} ${member.lastName || ""}`.trim(), label];
  });
  const guestRows = (session.unregisteredAttendees || []).map((attendee) => [
    attendee.name,
    "Present (guest)",
  ]);
  return [...memberRows, ...guestRows];
}

export default function AttendanceHistoryDetailPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [members, setMembers] = useState(() => getCached("/members/") || []);
  const [session, setSession] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let mounted = true;
    Promise.all([getAttendanceHistory(), getMembers().catch(() => null)])
      .then(([sessions, memberData]) => {
        if (!mounted) return;
        const found = sessions.find((item) => String(item.id) === String(sessionId));
        if (!found) {
          toast.error("Attendance session could not be found.");
          navigate("/attendance/sessions", { replace: true });
          return;
        }
        setSession(found);
        setLoadError("");
        if (Array.isArray(memberData) && memberData.length) setMembers(memberData);
      })
      .catch((error) => {
        setLoadError(
          apiErrorMessage(error, "Attendance details could not be loaded."),
        );
      })
      .finally(() => mounted && setIsLoading(false));
    return () => { mounted = false; };
  }, [navigate, retryCount, sessionId, toast]);

  function exportDetails() {
    if (!session) return;
    exportToExcel([{
      name: "Session Details",
      reportName: session.eventName || labelForType(session.type, session.checkpoint),
      period: session.date,
      columns: ["Member", "Status"],
      rows: getExportRows(session, members),
    }], `attendance-${session.date || "session"}.xlsx`);
  }

  function exportCsv() {
    if (!session) return;
    exportToCsv(["Member", "Status"], getExportRows(session, members), `attendance-${session.date || "session"}.csv`);
  }

  function exportPdf() {
    if (!session) return;
    printReport({
      title: session.eventName || "Attendance session",
      subtitle: session.date,
      columns: ["Member", "Status"],
      rows: getExportRows(session, members),
    });
  }

  if (isLoading) return <LoadingState label="Loading attendance details..." />;
  if (!session) {
    return (
      <div className="space-y-4">
        <InlineLoadError
          title="Attendance details are unavailable"
          message={loadError || "This attendance session could not be found."}
          onRetry={() => {
            setIsLoading(true);
            setRetryCount((current) => current + 1);
          }}
          isRetrying={isLoading}
        />
        <button
          type="button"
          onClick={() => navigate("/attendance/sessions")}
          className="text-sm font-semibold text-[#154d78] hover:underline"
        >
          Back to sessions
        </button>
      </div>
    );
  }

  return <div className="space-y-6"><AttendanceNavigation /><div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><div className="flex items-center gap-2"><History className="h-5 w-5 text-[#154d78]" /><h1 className="text-2xl font-semibold text-gray-900">Session details</h1></div><p className="mt-1 text-sm text-gray-500">{session.eventName || labelForType(session.type, session.checkpoint)} · {session.date}</p></div><AttendanceExportMenu onExcel={exportDetails} onCsv={exportCsv} onPdf={exportPdf} /></div><SectionCard title="Recorded attendance"><AttendanceHistoryPanel members={members} sessions={[session]} type={{ title: session.eventName || labelForType(session.type, session.checkpoint) }} filter="" onFilterChange={() => {}} /></SectionCard></div>;
}
