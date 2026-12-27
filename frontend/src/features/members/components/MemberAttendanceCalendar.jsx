import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
} from "lucide-react";
import InlineLoadError from "../../../components/ui/InlineLoadError";
import { apiErrorMessage } from "../../../lib/apiClient";
import { getMemberAttendance } from "../api";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ATTENDANCE_FILTERS = [
  { id: "all", label: "All attendance" },
  { id: "services", label: "Church services" },
  { id: "sunday_school", label: "Sunday School" },
];

function dateKey(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isPending(record) {
  if (["draft", "open"].includes(record.sessionStatus)) return true;
  return (
    record.sessionStatus === "reopened" &&
    record.effectiveStatus !== "locked"
  );
}

function isFinalized(record) {
  return (
    ["submitted", "locked"].includes(record.sessionStatus) ||
    (record.sessionStatus === "reopened" &&
      record.effectiveStatus === "locked")
  );
}

function statusColor(record) {
  if (isPending(record)) return "bg-amber-500";
  if (record.attendanceStatus === "present") return "bg-emerald-500";
  if (record.attendanceStatus === "absent") return "bg-rose-500";
  return "bg-gray-400";
}

function statusLabel(record) {
  if (isPending(record)) return "Pending";
  if (record.attendanceStatus === "present") return "Present";
  if (record.attendanceStatus === "absent") return "Absent";
  return "Not recorded";
}

function recordTitle(record) {
  if (record.kind === "sunday_school") {
    return `${record.className} · Sunday School`;
  }

  const serviceNames = {
    sunday: "Sunday Service",
    tuesday: "Tuesday Bible Study",
    thursday: "Thursday Prayer Meeting",
    special: record.title || "Special Programme",
  };
  const serviceName = serviceNames[record.serviceType] || "Church Service";

  if (record.serviceType === "sunday" && record.stage) {
    const stageNames = {
      pre_sermon: "Pre-Sermon",
      post_sermon: "Post-Sermon",
    };
    return `${serviceName} · ${stageNames[record.stage] || record.stage}`;
  }

  return serviceName;
}

function AttendanceSummary({
  title,
  records,
  monthLabel,
  isLoading,
  loadError,
  isAvailable = true,
}) {
  const finalized = records.filter(
    (record) =>
      isFinalized(record) &&
      ["present", "absent"].includes(record.attendanceStatus),
  );
  const present = finalized.filter(
    (record) => record.attendanceStatus === "present",
  ).length;

  return (
    <div
      className="rounded-xl border border-gray-100 bg-gray-50 px-3.5 py-3"
      aria-busy={isLoading}
    >
      <p className="text-xs font-medium text-gray-500">
        {title} · {monthLabel}
      </p>
      {loadError ? (
        <p className="mt-1 text-sm text-gray-500">
          Couldn’t load this month’s results.
        </p>
      ) : isLoading ? (
        <p className="mt-1 text-sm text-gray-500" role="status">
          Loading this month’s results…
        </p>
      ) : !isAvailable ? (
        <p className="mt-1 text-sm text-gray-500">
          Not available for this account.
        </p>
      ) : (
        <p className="mt-1 text-base font-semibold text-gray-900">
          {present}
          <span className="font-normal text-gray-400">
            {" "}
            / {finalized.length}
          </span>
          <span className="ml-1 text-xs font-medium text-gray-500">
            recorded present
          </span>
        </p>
      )}
    </div>
  );
}

export default function MemberAttendanceCalendar({
  memberId,
  isOpen,
  showSundaySchool,
}) {
  const [viewedMonth, setViewedMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(() => {
    const today = new Date();
    return dateKey(today.getFullYear(), today.getMonth(), today.getDate());
  });
  const [filter, setFilter] = useState("all");
  const [attendance, setAttendance] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  const year = viewedMonth.getFullYear();
  const month = viewedMonth.getMonth();
  const monthValue = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthLabel = viewedMonth.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const monthAttendance =
    attendance?.month === monthValue ? attendance.data : null;
  const today = new Date();
  const isCurrentMonth =
    today.getFullYear() === year && today.getMonth() === month;

  useEffect(() => {
    if (!isOpen || !memberId) return undefined;

    let isCurrentRequest = true;
    setIsLoading(true);
    setLoadError("");
    setAttendance(null);

    getMemberAttendance(memberId, monthValue)
      .then((result) => {
        if (isCurrentRequest) {
          setAttendance({ month: monthValue, data: result });
        }
      })
      .catch((error) => {
        if (isCurrentRequest) {
          setLoadError(
            apiErrorMessage(error, "Member attendance couldn't be loaded."),
          );
        }
      })
      .finally(() => {
        if (isCurrentRequest) setIsLoading(false);
      });

    return () => {
      isCurrentRequest = false;
    };
  }, [isOpen, memberId, monthValue, retryCount]);

  const allRecords = useMemo(() => {
    if (!monthAttendance) return [];
    return [
      ...monthAttendance.churchServices.map((record) => ({
        ...record,
        kind: "church_service",
      })),
      ...monthAttendance.sundaySchool.map((record) => ({
        ...record,
        kind: "sunday_school",
      })),
    ].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        recordTitle(a).localeCompare(recordTitle(b)),
    );
  }, [monthAttendance]);

  const visibleRecords = allRecords.filter((record) => {
    if (filter === "services") return record.kind === "church_service";
    if (filter === "sunday_school") return record.kind === "sunday_school";
    return true;
  });

  const recordsByDay = useMemo(() => {
    const grouped = new Map();
    visibleRecords.forEach((record) => {
      const records = grouped.get(record.date) || [];
      records.push(record);
      grouped.set(record.date, records);
    });
    return grouped;
  }, [visibleRecords]);

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [
    ...Array(firstDayOfWeek).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const selectedRecords = recordsByDay.get(selectedDay) || [];

  function changeMonth(offset) {
    setViewedMonth(new Date(year, month + offset, 1));
    setSelectedDay("");
  }

  function retryLoad() {
    setRetryCount((count) => count + 1);
  }

  return (
    <section
      aria-labelledby="member-attendance-heading"
      className="border-t border-gray-100 px-5 py-5 sm:px-7 sm:py-6"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarDays
              className="h-4 w-4 text-[#154d78]"
              aria-hidden="true"
            />
            <h2
              id="member-attendance-heading"
              className="text-sm font-semibold text-gray-900"
            >
              Attendance history
            </h2>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Explore recorded attendance by date.
          </p>
        </div>
        {showSundaySchool && (
          <div
            aria-label="Filter attendance"
            className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1"
          >
            {ATTENDANCE_FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setFilter(option.id)}
                aria-pressed={filter === option.id}
                className={`${`rounded-md px-2.5 py-1.5 text-xs font-medium transition sm:px-3 ${
                  filter === option.id
                    ? "bg-white text-[#154d78] shadow-sm"
                    : "text-gray-500 hover:text-gray-800"
                }`} cursor-pointer`}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mb-4 grid gap-2 sm:grid-cols-2">
        <AttendanceSummary
          title="Church services"
          records={monthAttendance?.churchServices || []}
          monthLabel={monthLabel}
          isLoading={!loadError && (isLoading || !monthAttendance)}
          loadError={loadError}
        />
        <AttendanceSummary
          title="Sunday School"
          records={monthAttendance?.sundaySchool || []}
          monthLabel={monthLabel}
          isLoading={!loadError && (isLoading || !monthAttendance)}
          loadError={loadError}
          isAvailable={
            monthAttendance ? monthAttendance.sundaySchoolAvailable : true
          }
        />
      </div>

      {loadError ? (
        <InlineLoadError
          title="Attendance history couldn't be loaded"
          message={loadError}
          onRetry={retryLoad}
          isRetrying={isLoading}
        />
      ) : (
        <>
          <div className="rounded-xl border border-gray-100 bg-white p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => changeMonth(-1)}
                aria-label="Previous month"
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <div className="text-center">
                <p className="text-sm font-semibold text-gray-900">
                  {viewedMonth.toLocaleDateString("en-US", {
                    month: "long",
                    year: "numeric",
                  })}
                </p>
                <p className="text-[11px] text-gray-400">
                  {isLoading
                    ? "Loading attendance..."
                    : `${visibleRecords.length} recorded sessions`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => changeMonth(1)}
                aria-label="Next month"
                className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-gray-400">
              {WEEKDAY_LABELS.map((weekday) => (
                <div key={weekday} className="py-1.5">
                  {weekday}
                </div>
              ))}
            </div>

            <div
              className={`grid grid-cols-7 gap-1 transition-opacity ${
                isLoading ? "opacity-50" : ""
              }`}
              aria-busy={isLoading}
            >
              {cells.map((day, index) => {
                if (day === null) {
                  return <div key={`blank-${index}`} aria-hidden="true" />;
                }

                const key = dateKey(year, month, day);
                const dayRecords = recordsByDay.get(key) || [];
                const isSelected = selectedDay === key;
                const isToday = isCurrentMonth && today.getDate() === day;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedDay(key)}
                    aria-pressed={isSelected}
                    aria-label={`${viewedMonth.toLocaleDateString("en-US", {
                      month: "long",
                    })} ${day}${dayRecords.length ? `, ${dayRecords.length} attendance records` : ", no attendance records"}`}
                    className={`${`relative flex aspect-square min-h-9 flex-col items-center justify-center gap-1 rounded-lg text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#154d78] ${
                      isSelected
                        ? "bg-[#154d78]/10 font-semibold text-[#154d78]"
                        : isToday
                          ? "font-semibold text-[#154d78] ring-1 ring-inset ring-[#154d78]/30"
                          : "text-gray-700 hover:bg-gray-50"
                    }`} cursor-pointer`}
                  >
                    <span>{day}</span>
                    {dayRecords.length > 0 && (
                      <span
                        aria-hidden="true"
                        className="flex h-1.5 items-center justify-center gap-0.5"
                      >
                        {dayRecords.slice(0, 3).map((record) => (
                          <span
                            key={`${record.kind}-${record.id}`}
                            className={`h-1.5 w-1.5 rounded-full ${statusColor(record)}`}
                          />
                        ))}
                        {dayRecords.length > 3 && (
                          <span className="text-[8px] leading-none text-gray-500">
                            +{dayRecords.length - 3}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-gray-500">
            {[
              ["bg-emerald-500", "Present"],
              ["bg-rose-500", "Absent"],
              ["bg-amber-500", "Pending"],
              ["bg-gray-400", "Not recorded"],
            ].map(([color, label]) => (
              <span key={label} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${color}`} />
                {label}
              </span>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 sm:p-4">
            <div className="mb-3 flex items-center gap-2">
              <Clock3
                className="h-4 w-4 text-gray-400"
                aria-hidden="true"
              />
              <h3 className="text-sm font-semibold text-gray-800">
                {selectedDay
                  ? new Date(`${selectedDay}T00:00:00`).toLocaleDateString(
                      "en-US",
                      {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                      },
                    )
                  : "Select a date"}
              </h3>
            </div>
            {selectedRecords.length === 0 ? (
              <p className="text-sm text-gray-500">
                {isLoading
                  ? "Loading this date’s records..."
                  : "No attendance sessions were recorded for this date."}
              </p>
            ) : (
              <ul className="divide-y divide-gray-200/70">
                {selectedRecords.map((record) => (
                  <li
                    key={`${record.kind}-${record.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span className="text-sm font-medium text-gray-800">
                      {recordTitle(record)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                        isPending(record)
                          ? "bg-amber-50 text-amber-800"
                          : record.attendanceStatus === "present"
                            ? "bg-emerald-50 text-emerald-800"
                            : record.attendanceStatus === "absent"
                              ? "bg-rose-50 text-rose-800"
                              : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${statusColor(record)}`}
                        aria-hidden="true"
                      />
                      {statusLabel(record)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
