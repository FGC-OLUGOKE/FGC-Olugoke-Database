import { useEffect, useState } from "react";
import { ArrowLeft, History } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";

import InlineLoadError from "../../components/ui/InlineLoadError";
import LoadingState from "../../components/ui/LoadingState";
import SectionCard from "../../components/ui/SectionCard";
import { apiErrorMessage, getCached } from "../../lib/apiClient";
import { exportToCsv, exportToExcel, printReport } from "../../lib/exportUtils";
import { useToast } from "../../components/ui/ToastProvider";
import { getMembers } from "../members/api";
import { getAttendanceHistory } from "./api";
import AttendanceExportMenu from "./component/AttendanceExportMenu";
import AttendanceNavigation from "./component/AttendanceNavigation";
import { AttendanceSessionDetails } from "./component/AttendanceHistoryPanel";
import { labelForType } from "./attendanceUtils";

function getExportRows(session, members) {
  const attendance = session.attendance || {};
  const memberRows = members.map((member) => {
    const status = attendance[member.id] || "not-recorded";
    const label =
      status === "not-recorded" || status === "not_recorded"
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

function BackToSessionsLink() {
  return (
    <Link
      to="/attendance/sessions"
      className="inline-flex items-center gap-2 text-sm font-semibold text-gray-600 transition hover:text-[#154d78] cursor-pointer"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to sessions
    </Link>
  );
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
    let isMounted = true;

    Promise.all([getAttendanceHistory(), getMembers().catch(() => null)])
      .then(([sessions, memberData]) => {
        if (!isMounted) return;

        const foundSession = sessions.find(
          (item) => String(item.id) === String(sessionId),
        );
        if (!foundSession) {
          toast.error("Attendance session could not be found.");
          navigate("/attendance/sessions", { replace: true });
          return;
        }

        setSession(foundSession);
        setLoadError("");
        if (Array.isArray(memberData)) setMembers(memberData);
      })
      .catch((error) => {
        if (isMounted) {
          setLoadError(
            apiErrorMessage(error, "Attendance details could not be loaded."),
          );
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [navigate, retryCount, sessionId, toast]);

  function getCurrentExportRows() {
    return getExportRows(session, members);
  }

  function exportDetails() {
    exportToExcel(
      [
        {
          name: "Session Details",
          reportName:
            session.eventName ||
            labelForType(session.type, session.checkpoint),
          period: session.date,
          columns: ["Member", "Status"],
          rows: getCurrentExportRows(),
        },
      ],
      `attendance-${session.date || "session"}.xlsx`,
    );
  }

  function exportCsv() {
    exportToCsv(
      ["Member", "Status"],
      getCurrentExportRows(),
      `attendance-${session.date || "session"}.csv`,
    );
  }

  function exportPdf() {
    printReport({
      title: session.eventName || "Attendance session",
      subtitle: session.date,
      columns: ["Member", "Status"],
      rows: getCurrentExportRows(),
    });
  }

  function retryLoad() {
    setIsLoading(true);
    setRetryCount((current) => current + 1);
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <AttendanceNavigation />
        <BackToSessionsLink />
        <LoadingState label="Loading attendance details..." />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="space-y-6">
        <AttendanceNavigation />
        <BackToSessionsLink />
        <div className="space-y-4">
          <InlineLoadError
            title="Attendance details are unavailable"
            message={
              loadError || "This attendance session could not be found."
            }
            onRetry={retryLoad}
            isRetrying={isLoading}
          />
        </div>
      </div>
    );
  }

  const reportTitle =
    session.eventName || labelForType(session.type, session.checkpoint);

  return (
    <div className="space-y-6">
      <AttendanceNavigation />
      <BackToSessionsLink />

      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-[#154d78]" aria-hidden="true" />
            <h1 className="text-2xl font-semibold text-gray-900">
              Session details
            </h1>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            {reportTitle} · {session.date}
          </p>
        </div>
        <AttendanceExportMenu
          onExcel={exportDetails}
          onCsv={exportCsv}
          onPdf={exportPdf}
        />
      </header>

      <SectionCard title="Recorded attendance">
        <AttendanceSessionDetails session={session} members={members} />
      </SectionCard>
    </div>
  );
}
