
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ClipboardCheck,
  Plus,
  RefreshCw,
  UserRound,
  Users,
  X,
} from "lucide-react";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import { useToast } from "../../components/ui/ToastProvider";
import {
  addSundaySchoolGuest,
  getSundaySchoolSession,
  getSundaySchoolSessionRoster,
  recordSundaySchoolAttendance,
  removeSundaySchoolGuest,
  reopenSundaySchoolSession,
  submitSundaySchoolSession,
} from "./api";

function formatDate(value) {
  if (!value) return "";

  return new Date(`${value}T12:00:00Z`).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}

function memberName(member) {
  return [member.first_name, member.last_name].filter(Boolean).join(" ");
}

function StatusBadge({ status }) {
  const styles = {
    submitted: "bg-green-50 text-green-700",
    reopened: "bg-purple-50 text-purple-700",
    open: "bg-amber-50 text-amber-700",
  };

  const labels = {
    submitted: "Submitted",
    reopened: "Reopened",
    open: "Open",
  };

  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-medium ${
        styles[status] || styles.open
      }`}
    >
      {labels[status] || "Open"}
    </span>
  );
}

export default function SundaySchoolSessionPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [session, setSession] = useState(null);
  const [members, setMembers] = useState([]);
  const [guests, setGuests] = useState([]);
  const [search, setSearch] = useState("");
  const [guestName, setGuestName] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [savingMemberId, setSavingMemberId] = useState(null);
  const [isAddingGuest, setIsAddingGuest] = useState(false);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);

  const isSubmitted = session?.status === "submitted";

  const loadSession = useCallback(async () => {
    setIsLoading(true);

    try {
      const [sessionData, rosterData] = await Promise.all([
        getSundaySchoolSession(sessionId),
        getSundaySchoolSessionRoster(sessionId),
      ]);

      setSession(sessionData);
      setMembers(rosterData.members || []);
      setGuests(sessionData.guests || []);
    } catch (error) {
      toast.error(error.message || "Attendance session could not be loaded.");
    } finally {
      setIsLoading(false);
    }
  }, [sessionId, toast]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const totals = useMemo(() => {
    const present = members.filter(
      (member) => member.attendance_status === "present",
    ).length;

    const absent = members.filter(
      (member) => member.attendance_status === "absent",
    ).length;

    const notRecorded = members.length - present - absent;

    return {
      total: members.length,
      present,
      absent,
      notRecorded,
      guests: guests.length,
    };
  }, [members, guests]);

  const visibleMembers = useMemo(() => {
    const query = search.trim().toLowerCase();

    return members.filter((member) =>
      memberName(member).toLowerCase().includes(query),
    );
  }, [members, search]);

  async function changeMemberStatus(memberId, status) {
    if (isSubmitted || savingMemberId !== null) return;

    setSavingMemberId(memberId);

    try {
      await recordSundaySchoolAttendance(sessionId, memberId, status);

      setMembers((current) =>
        current.map((member) =>
          member.id === memberId
            ? { ...member, attendance_status: status }
            : member,
        ),
      );
    } catch (error) {
      toast.error(error.message || "Attendance could not be updated.");
    } finally {
      setSavingMemberId(null);
    }
  }

  async function handleAddGuest(event) {
    event.preventDefault();

    const name = guestName.trim();

    if (!name || isAddingGuest || isSubmitted) return;

    setIsAddingGuest(true);

    try {
      const guest = await addSundaySchoolGuest(sessionId, { name });

      setGuests((current) => [...current, guest]);
      setGuestName("");
      toast.success("Guest added.");
    } catch (error) {
      toast.error(error.message || "Guest could not be added.");
    } finally {
      setIsAddingGuest(false);
    }
  }

  async function handleRemoveGuest(guestId) {
    try {
      await removeSundaySchoolGuest(sessionId, guestId);
      setGuests((current) =>
        current.filter((guest) => guest.id !== guestId),
      );
      toast.success("Guest removed.");
    } catch (error) {
      toast.error(error.message || "Guest could not be removed.");
    }
  }

  async function handleStatusChange() {
    if (!confirmAction || isChangingStatus) return;

    setIsChangingStatus(true);

    try {
      if (confirmAction === "submit") {
        await submitSundaySchoolSession(sessionId);
        toast.success("Attendance submitted successfully.");
      } else {
        await reopenSundaySchoolSession(sessionId);
        toast.success("Attendance session reopened.");
      }

      setConfirmAction(null);
      await loadSession();
    } catch (error) {
      toast.error(error.message || "The session status could not be changed.");
    } finally {
      setIsChangingStatus(false);
    }
  }

  if (isLoading) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
        Loading attendance session...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-8 text-center">
        <p className="text-gray-700">This attendance session could not be found.</p>
        <button
          type="button"
          onClick={() => navigate("/sunday-school")}
          className="mt-4 text-sm font-semibold text-[#154d78]"
        >
          Back to Sunday School
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate("/sunday-school")}
            className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-gray-500 hover:text-[#154d78]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to classes
          </button>

          <h1 className="text-2xl font-semibold text-gray-900">
            {session.class_name}
          </h1>

          <p className="mt-1 text-sm text-gray-500">
            Attendance for {formatDate(session.date)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge status={session.status} />

          <button
            type="button"
            onClick={loadSession}
            disabled={isLoading}
            aria-label="Refresh attendance"
            className="rounded-lg border border-gray-200 bg-white p-2 text-gray-600 hover:bg-gray-50"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { label: "Members", value: totals.total },
          { label: "Present", value: totals.present },
          { label: "Absent", value: totals.absent },
          { label: "Not recorded", value: totals.notRecorded },
          { label: "Guests", value: totals.guests },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-gray-200 bg-white p-4"
          >
            <p className="text-xs text-gray-500">{item.label}</p>
            <p className="mt-1 text-2xl font-semibold text-gray-900">
              {item.value}
            </p>
          </div>
        ))}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-5">
          <div>
            <h2 className="font-semibold text-gray-900">Class members</h2>
            <p className="mt-1 text-sm text-gray-500">
              Mark each member's attendance.
            </p>
          </div>

          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search members..."
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#154d78] sm:w-64"
          />
        </div>

        {visibleMembers.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500">
            No members found.
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {visibleMembers.map((member) => {
              const status = member.attendance_status || "not_recorded";
              const isSaving = savingMemberId === member.id;

              return (
                <div
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#154d78]/10 text-[#154d78]">
                      <UserRound className="h-5 w-5" />
                    </div>

                    <div className="min-w-0">
                      <p className="truncate font-medium text-gray-900">
                        {memberName(member)}
                      </p>
                      <p className="text-xs text-gray-500">
                        {member.membership_id || member.category || "Member"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { value: "present", label: "Present" },
                      { value: "absent", label: "Absent" },
                      { value: "not_recorded", label: "Not recorded" },
                    ].map((option) => {
                      const active = status === option.value;

                      return (
                        <button
                          key={option.value}
                          type="button"
                          disabled={isSubmitted || isSaving}
                          onClick={() =>
                            changeMemberStatus(member.id, option.value)
                          }
                          className={`rounded-lg border px-3 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                            active
                              ? option.value === "present"
                                ? "border-green-200 bg-green-50 text-green-700"
                                : option.value === "absent"
                                  ? "border-red-200 bg-red-50 text-red-700"
                                  : "border-gray-300 bg-gray-100 text-gray-700"
                              : "border-gray-200 bg-white text-gray-500 hover:bg-gray-50"
                          }`}
                        >
                          {isSaving && active ? "Saving..." : option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-5">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[#154d78]" />
          <h2 className="font-semibold text-gray-900">Guests</h2>
        </div>

        <form
          onSubmit={handleAddGuest}
          className="mt-4 flex flex-wrap gap-2"
        >
          <input
            value={guestName}
            onChange={(event) => setGuestName(event.target.value)}
            disabled={isSubmitted || isAddingGuest}
            placeholder="Guest's full name"
            className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#154d78] disabled:bg-gray-50"
          />

          <button
            type="submit"
            disabled={isSubmitted || isAddingGuest || !guestName.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#154d78] px-4 py-2 text-sm font-semibold text-white hover:bg-[#103d60] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Add guest
          </button>
        </form>

        {guests.length > 0 && (
          <div className="mt-4 divide-y divide-gray-100">
            {guests.map((guest) => (
              <div
                key={guest.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    {guest.name}
                  </p>
                  {guest.gender && (
                    <p className="text-xs text-gray-500">{guest.gender}</p>
                  )}
                </div>

                {!isSubmitted && (
                  <button
                    type="button"
                    onClick={() => handleRemoveGuest(guest.id)}
                    aria-label={`Remove ${guest.name}`}
                    className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-[#9e263b]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {guests.length === 0 && (
          <p className="mt-4 text-sm text-gray-500">
            No guests have been added.
          </p>
        )}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-5">
        <div>
          <h2 className="font-semibold text-gray-900">
            {isSubmitted ? "Attendance submitted" : "Finish attendance"}
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            {isSubmitted
              ? "This session is locked. Reopen it to make changes."
              : "Submit when you have finished recording attendance."}
          </p>
        </div>

        {isSubmitted ? (
          <button
            type="button"
            onClick={() => setConfirmAction("reopen")}
            className="rounded-lg border border-[#4a2969]/30 px-4 py-2.5 text-sm font-semibold text-[#4a2969] hover:bg-[#4a2969]/5"
          >
            Reopen session
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmAction("submit")}
            className="inline-flex items-center gap-2 rounded-lg bg-[#154d78] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#103d60]"
          >
            <Check className="h-4 w-4" />
            Submit attendance
          </button>
        )}
      </section>

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction === "submit"
            ? "Submit this attendance session?"
            : "Reopen this attendance session?"
        }
        description={
          confirmAction === "submit"
            ? "Submitting will lock this session and prevent further changes."
            : "Reopening will allow attendance changes again, subject to your permissions."
        }
        confirmLabel={
          confirmAction === "submit" ? "Submit attendance" : "Reopen session"
        }
        confirmVariant="primary"
        loadingLabel="Please wait..."
        isLoading={isChangingStatus}
        onConfirm={handleStatusChange}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
