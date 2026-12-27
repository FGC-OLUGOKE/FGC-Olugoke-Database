import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  CircleCheck,
  Clock3,
  LoaderCircle,
  Phone,
  Search,
  UsersRound,
  X,
} from "lucide-react";

import AttendanceNavigation from "./component/AttendanceNavigation";
import Button from "../../components/ui/Button";
import InlineLoadError from "../../components/ui/InlineLoadError";
import Select from "../../components/ui/Select";
import { useToast } from "../../components/ui/ToastProvider";
import { apiErrorMessage } from "../../lib/apiClient";
import {
  getAttendanceFollowUps,
  recordAttendanceFollowUp,
} from "./api";

const FILTERS = [
  { value: "all", label: "All members" },
  { value: "needs_contact", label: "Needs contact" },
  { value: "contacted", label: "Contacted" },
];
const EMPTY_CASES = [];

function formatDate(value, fallback = "No recorded attendance") {
  if (!value) return fallback;
  return new Date(`${value}T12:00:00Z`).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}

function formatDateTime(value) {
  if (!value) return "Date unavailable";
  return new Date(value).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
}

function memberName(member) {
  return `${member.first_name} ${member.last_name}`.trim();
}

function initials(member) {
  return `${member.first_name?.[0] || ""}${member.last_name?.[0] || ""}`
    .toUpperCase();
}

function SummaryCard({ icon: Icon, label, value, description, tone }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span
          className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <p className="text-sm text-gray-500">{label}</p>
          <p className="text-2xl font-semibold text-gray-900">
            {value}
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs text-gray-500">{description}</p>
    </div>
  );
}

export default function AttendanceFollowUpPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedCase, setSelectedCase] = useState(null);
  const [note, setNote] = useState("");
  const [nextFollowUpDate, setNextFollowUpDate] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const loadFollowUps = useCallback(async (showLoading = false) => {
    if (showLoading) setIsLoading(true);
    try {
      const result = await getAttendanceFollowUps();
      setData(result);
      setLoadError("");
    } catch (error) {
      setLoadError(
        apiErrorMessage(error, "Attendance follow-ups could not be loaded."),
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    getAttendanceFollowUps()
      .then((result) => {
        if (isMounted) {
          setData(result);
          setLoadError("");
        }
      })
      .catch((error) => {
        if (isMounted) {
          setLoadError(
            apiErrorMessage(
              error,
              "Attendance follow-ups could not be loaded.",
            ),
          );
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedCase) return undefined;

    function closeOnEscape(event) {
      if (event.key === "Escape" && !isSaving) {
        setSelectedCase(null);
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedCase, isSaving]);

  const cases = data?.cases || EMPTY_CASES;
  const filteredCases = useMemo(() => {
    const query = search.trim().toLowerCase();
    return cases.filter((item) => {
      if (filter !== "all" && item.status !== filter) return false;
      if (!query) return true;
      return `${memberName(item.member)} ${item.member.category}`
        .toLowerCase()
        .includes(query);
    });
  }, [cases, filter, search]);

  function openFollowUp(item) {
    setSelectedCase(item);
    setNote(item.follow_up?.note || "");
    setNextFollowUpDate(item.follow_up?.next_follow_up_date || "");
  }

  async function saveFollowUp(event) {
    event.preventDefault();
    if (!selectedCase) return;

    setIsSaving(true);
    try {
      await recordAttendanceFollowUp({
        member_id: selectedCase.member.id,
        trigger_date: selectedCase.trigger_date,
        note,
        next_follow_up_date: nextFollowUpDate || null,
      });
      toast.success("Follow-up saved.");
      setSelectedCase(null);
      await loadFollowUps(true);
    } catch (error) {
      toast.apiError(error, "The follow-up could not be saved.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <AttendanceNavigation />

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#154d78]">
            Attendance management
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-gray-900">
            Attendance follow-up
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-500">
            Identify members absent for three consecutive Sunday services and
            keep a record of check-ins.
          </p>
        </div>
      </header>

      {loadError && (
        <InlineLoadError
          title="Attendance follow-ups couldn't be loaded"
          message={loadError}
          onRetry={() => loadFollowUps(true)}
          isRetrying={isLoading}
        />
      )}

      <section
        aria-label="Follow-up summary"
        aria-busy={isLoading}
        className="grid gap-3 sm:grid-cols-3"
      >
        <SummaryCard
          icon={UsersRound}
          label="Needs contact"
          value={
            loadError && !data
              ? "—"
              : isLoading && !data
                ? "…"
                : data?.summary.needs_contact ?? 0
          }
          description="Currently meets the three-Sunday rule and has no contact recorded."
          tone="bg-amber-50 text-amber-700"
        />
        <SummaryCard
          icon={Phone}
          label="Contacted"
          value={
            loadError && !data
              ? "—"
              : isLoading && !data
                ? "…"
                : data?.summary.contacted ?? 0
          }
          description="Currently flagged members with a recorded check-in."
          tone="bg-blue-50 text-[#154d78]"
        />
        <SummaryCard
          icon={Check}
          label="Returned since contact"
          value={
            loadError && !data
              ? "—"
              : isLoading && !data
                ? "…"
                : data?.summary.returned ?? 0
          }
          description="Recently contacted members recorded present afterward."
          tone="bg-emerald-50 text-emerald-700"
        />
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <header className="flex flex-col gap-4 border-b border-gray-100 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#154d78]">
              Follow-up queue
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-gray-900">
              Members to check in with
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Members meeting the three-Sunday follow-up rule.
            </p>
          </div>
        </header>

        <div className="flex w-full flex-row items-center gap-2 border-b border-gray-100 bg-white px-5 py-4 sm:gap-3">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search follow-up members</span>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Find a member"
              className="h-11 w-full min-w-0 rounded-xl border border-gray-200 bg-white py-2.5 pl-11 pr-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-[#154d78] focus:ring-2 focus:ring-[#154d78]/20 focus-visible:outline-none"
            />
          </label>
          <div className="w-36 shrink-0 sm:w-52">
            <Select
              aria-label="Filter follow-up members"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              options={FILTERS}
              className="h-11 rounded-lg bg-white text-gray-700"
            />
          </div>
        </div>

        {isLoading && !data ? (
          <div className="flex items-center justify-center gap-2 px-5 py-14 text-sm text-gray-500">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span role="status">Loading attendance follow-ups…</span>
          </div>
        ) : loadError && !data ? (
          <div className="px-5 py-14 text-center text-sm text-gray-500">
            Follow-up members are unavailable until attendance data loads.
          </div>
        ) : filteredCases.length === 0 ? (
          <div className="px-5 py-12 sm:py-16">
            <div className="mx-auto max-w-md text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#154d78]/[0.07] text-[#154d78]">
                <CircleCheck className="h-7 w-7" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-base font-semibold text-gray-900">
                {cases.length === 0
                  ? "No members need a check-in right now"
                  : "No matching members"}
              </h3>
              <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-gray-500">
                {cases.length === 0
                  ? "The follow-up list will appear here when a member meets the attendance criteria."
                  : "Try another filter or search for a different name."}
              </p>
            </div>
          </div>
        ) : (
          <ul className="space-y-3 bg-gray-50/60 p-4 sm:p-5">
            {filteredCases.map((item) => (
              <li key={`${item.member.id}-${item.trigger_date}`}>
                <article className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition hover:border-[#154d78]/25 hover:shadow-md sm:p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#154d78]/[0.07] text-sm font-semibold text-[#154d78]">
                        {initials(item.member) || "?"}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-base font-semibold text-gray-900">
                            {memberName(item.member)}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                              item.status === "contacted"
                                ? "bg-blue-50 text-blue-700"
                                : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                item.status === "contacted"
                                  ? "bg-blue-500"
                                  : "bg-amber-500"
                              }`}
                            />
                            {item.status === "contacted"
                              ? "Contacted"
                              : "Needs contact"}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-gray-500">
                          {item.member.category}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant={
                        item.status === "contacted" ? "secondary" : "primary"
                      }
                      onClick={() => openFollowUp(item)}
                      className="shrink-0 self-start sm:self-center"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      {item.status === "contacted"
                        ? "Update check-in"
                        : "Record check-in"}
                    </Button>
                  </div>

                  <dl className="mt-4 grid gap-3 rounded-xl bg-gray-50 p-3.5 sm:grid-cols-3 sm:px-4">
                    <div>
                      <dt className="text-xs font-medium text-gray-500">
                        Absence streak
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-gray-900">
                        {item.consecutive_absences} Sundays
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-gray-500">
                        Last attended
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-gray-900">
                        {formatDate(item.last_attended_date)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-gray-500">
                        Next check-in
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-gray-900">
                        {formatDate(
                          item.follow_up?.next_follow_up_date,
                          "Not scheduled",
                        )}
                      </dd>
                    </div>
                  </dl>
                  {item.follow_up?.note && (
                    <p className="mt-3 rounded-lg border-l-2 border-[#154d78]/30 pl-3 text-sm leading-6 text-gray-600">
                      {item.follow_up.note}
                    </p>
                  )}
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-4 py-4 sm:px-5">
          <h2 className="text-base font-semibold text-gray-900">
            Recent check-ins
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            Contact records from the last 30 days.
          </p>
        </div>
        {data?.recent_contacts?.length ? (
          <ul className="divide-y divide-gray-100">
            {data.recent_contacts.map((contact) => (
              <li
                key={`${contact.member.id}-${contact.trigger_date}`}
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0">
                  <p className="font-medium text-gray-900">
                    {memberName(contact.member)}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    Contacted {formatDateTime(contact.contacted_at)} by{" "}
                    {contact.contacted_by}
                  </p>
                  {contact.note && (
                    <p className="mt-1 line-clamp-2 text-sm text-gray-600">
                      {contact.note}
                    </p>
                  )}
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-xs font-semibold sm:self-center ${
                    contact.returned
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-gray-100 text-gray-600"
                  }`}
                >
                  {contact.returned ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {contact.returned
                    ? "Returned to service"
                    : "No later attendance recorded"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-gray-500">
            No check-ins have been recorded in the last 30 days.
          </p>
        )}
      </section>

      {selectedCase && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-gray-950/50 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSaving) {
              setSelectedCase(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="attendance-follow-up-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
              <div>
                <h2
                  id="attendance-follow-up-title"
                  className="text-lg font-semibold text-gray-900"
                >
                  {selectedCase.status === "contacted"
                    ? "Update follow-up"
                    : "Record member contact"}
                </h2>
                <p className="mt-1 text-sm text-gray-500">
                  {memberName(selectedCase.member)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCase(null)}
                disabled={isSaving}
                aria-label="Close follow-up form"
                className="rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </header>
            <form onSubmit={saveFollowUp} className="space-y-4 p-5">
              <p className="text-sm leading-6 text-gray-600">
                Save that a check-in was made. This does not send a message to
                the member.
              </p>
              <label className="block text-sm font-medium text-gray-700">
                Contact note
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  rows={4}
                  maxLength={5000}
                  placeholder="Add a brief note about the check-in (optional)"
                  className="mt-1 block w-full resize-y rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none transition focus:border-[#154d78] focus:ring-2 focus:ring-[#154d78]/10"
                />
              </label>
              <label className="block text-sm font-medium text-gray-700">
                Next check-in date
                <input
                  type="date"
                  value={nextFollowUpDate}
                  onChange={(event) => setNextFollowUpDate(event.target.value)}
                  className="mt-1 block h-10 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none transition focus:border-[#154d78] focus:ring-2 focus:ring-[#154d78]/10"
                />
              </label>
              <footer className="flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setSelectedCase(null)}
                  disabled={isSaving}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={isSaving}>
                  {isSaving && (
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  {isSaving ? "Saving..." : "Save contact"}
                </Button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
