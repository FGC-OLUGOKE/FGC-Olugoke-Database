import { useRef } from "react";
import { ArrowLeft, CalendarDays, Check } from "lucide-react";

import Button from "../../../components/ui/Button";
import SectionCard from "../../../components/ui/SectionCard";
import AttendanceMemberList from "./AttendanceMemberList";
import AttendanceNavigation from "./AttendanceNavigation";

export default function AttendanceSessionView({
  type,
  checkpoint,
  date,
  onDateChange,
  onBack,
  onCheckpointChange,
  totals,
  visibleMembers,
  attendance,
  search,
  onSearchChange,
  sortBy,
  onSortChange,
  categoryFilter,
  onCategoryFilterChange,
  onStatusChange,
  newAttendee,
  onNewAttendeeChange,
  onAddUnregistered,
  unregistered,
  onRemoveUnregistered,
  onSave,
  onSaveDraft,
  isSaving,
  sessionStatus = "draft",
  reopenedUntil,
  dateLocked = false,
}) {
  const markedCount = totals.present + totals.absent;
  const completion = totals.total
    ? Math.round((markedCount / totals.total) * 100)
    : 0;

  return (
    <div className="space-y-5 pb-4">
      <AttendanceNavigation onRecordClick={onBack} />
      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <button
          type="button"
          onClick={onBack}
          className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-gray-500 transition hover:text-[#154d78] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          All attendance
        </button>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#154d78]/10 text-[#154d78]">
              <CalendarDays className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">
                  {type.title}
                </h1>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${
                    sessionStatus === "submitted" ||
                    sessionStatus === "locked"
                      ? "bg-emerald-50 text-emerald-700"
                      : sessionStatus === "draft"
                        ? "bg-amber-50 text-amber-700"
                        : "bg-gray-100 text-gray-600"
                  }`}
                >
                  {sessionStatus === "not_saved"
                    ? "Not saved"
                    : sessionStatus === "submitted"
                      ? "Submitted"
                      : sessionStatus === "locked"
                        ? "Locked"
                        : sessionStatus === "reopened"
                          ? "Reopened"
                          : sessionStatus === "draft"
                            ? "Draft"
                            : sessionStatus}
                </span>
              </div>
              <p className="mt-1 text-sm text-gray-500">
                {sessionStatus === "reopened" && reopenedUntil
                  ? `Temporarily open until ${new Date(reopenedUntil).toLocaleTimeString("en-NG", {
                    hour: "numeric",
                    minute: "2-digit",
                    timeZone: "Africa/Lagos",
                  })} Nigeria time.`
                  : "Record and review attendance for this service."}
              </p>
            </div>
          </div>
          <DateField value={date} onChange={onDateChange} disabled={dateLocked} />
        </div>

        <div className="mt-5 border-t border-gray-100 pt-4">
          {type.id === "sunday-service" ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-gray-900">
                  Service checkpoint
                </p>
                <p className="mt-0.5 text-xs text-gray-500">
                  Choose when attendance is being recorded.
                </p>
              </div>
              <div
                role="group"
                aria-label="Service checkpoint"
                className="grid grid-cols-2 rounded-xl bg-gray-100 p-1 sm:w-80"
              >
                <TabButton
                  active={checkpoint === "pre-sermon"}
                  onClick={() => onCheckpointChange("pre-sermon")}
                >
                  Pre-sermon
                </TabButton>
                <TabButton
                  active={checkpoint === "post-sermon"}
                  onClick={() => onCheckpointChange("post-sermon")}
                >
                  Post-sermon
                </TabButton>
              </div>
            </div>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-600">
              Single attendance checkpoint
            </span>
          )}
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total attendees" value={totals.total} color="text-gray-900" />
        <Stat label="Present" value={totals.present} color="text-emerald-700" />
        <Stat label="Absent" value={totals.absent} color="text-[#9e263b]" />
        <Stat
          label="Not yet marked"
          value={totals.notRecorded}
          color="text-amber-700"
        />
      </div>

      <SectionCard
        title="Member attendance"
        headerContent={
          <span className="text-xs font-medium text-gray-500">
            {visibleMembers.length} {visibleMembers.length === 1 ? "member" : "members"} shown
          </span>
        }
      >
        <AttendanceMemberList
          members={visibleMembers}
          attendance={attendance}
          search={search}
          onSearchChange={onSearchChange}
          sortBy={sortBy}
          onSortChange={onSortChange}
          categoryFilter={categoryFilter}
          onCategoryFilterChange={onCategoryFilterChange}
          onStatusChange={onStatusChange}
          newAttendee={newAttendee}
          onNewAttendeeChange={onNewAttendeeChange}
          onAddUnregistered={onAddUnregistered}
          unregistered={unregistered}
          onRemoveUnregistered={onRemoveUnregistered}
        />
      </SectionCard>

      <div className="sticky bottom-0 z-20 -mx-4 border-t border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <p className="mb-2 text-xs text-gray-500">
              Changes are saved when you save a draft or submit this session.
            </p>
            <div className="flex items-center justify-between gap-3 text-xs text-gray-500">
              <span>
                {markedCount} of {totals.total} attendees marked
              </span>
              <span className="font-semibold text-gray-700">{completion}%</span>
            </div>
            <div
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100"
              role="progressbar"
              aria-label="Attendance marking progress"
              aria-valuenow={completion}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-[#154d78] transition-all"
                style={{ width: `${completion}%` }}
              />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={onSaveDraft}
              disabled={isSaving}
            >
              Save draft
            </Button>
            <Button type="button" onClick={onSave} disabled={isSaving}>
              {isSaving
                ? "Submitting..."
                : "Submit & lock"}
              <Check className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TabButton({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`${`rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
        active
          ? "bg-white text-[#154d78] shadow-sm"
          : "text-gray-500 hover:text-gray-800"
      }`} cursor-pointer`}
    >
      {children}
    </button>
  );
}

function Stat({ label, value, color }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${color}`}>{value}</p>
    </div>
  );
}

function DateField({ value, onChange, disabled }) {
  const inputRef = useRef(null);
  const formattedDate = value
    ? new Date(`${value}T00:00:00`).toLocaleDateString("en-NG", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Select a date";

  function openPicker() {
    if (typeof inputRef.current?.showPicker === "function") {
      inputRef.current.showPicker();
    } else {
      inputRef.current?.focus();
    }
  }

  return (
    <div className="w-full sm:w-56">
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
        Attendance date
      </p>
      <div className="relative">
        <button
          type="button"
          onClick={openPicker}
          disabled={disabled}
          className="flex h-11 w-full items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-3 text-left transition hover:border-[#154d78] hover:bg-white focus:outline-none focus:ring-2 focus:ring-[#154d78]/20 disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer"
        >
          <CalendarDays className="h-4 w-4 shrink-0 text-[#154d78]" />
          <span className="text-sm font-medium text-gray-800">
            {formattedDate}
          </span>
        </button>
        <input
          ref={inputRef}
          type="date"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
          aria-label="Attendance date"
        />
      </div>
    </div>
  );
}
