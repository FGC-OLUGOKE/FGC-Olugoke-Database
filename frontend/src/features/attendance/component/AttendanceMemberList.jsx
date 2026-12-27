import { useState } from "react";
import Pagination from "../../../components/ui/Pagination";
import { Check, ChevronDown, Search, UserPlus, Users, X } from "lucide-react";
import Button from "../../../components/ui/Button";
import EmptyState from "../../../components/ui/EmptyState";
import Input from "../../../components/ui/Input";
import Select from "../../../components/ui/Select";
import { memberName } from "../attendanceUtils";

export default function AttendanceMemberList({
    members,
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
}) {
    const [currentPage, setCurrentPage] = useState(1);
    const [guestEntryOpen, setGuestEntryOpen] = useState(false);
    const pageSize = 10;
    const totalPages = Math.max(1, Math.ceil(members.length / pageSize));
    const page = Math.min(currentPage, totalPages);

    const paginatedMembers = members.slice(
        (page - 1) * pageSize,
        page * pageSize
    );

    function handleSearchChange(value) {
        setCurrentPage(1);
        onSearchChange(value);
    }

    function handleCategoryChange(value) {
        setCurrentPage(1);
        onCategoryFilterChange(value);
    }

    function handleSortChange(value) {
        setCurrentPage(1);
        onSortChange(value);
    }

    function addGuest() {
        if (!newAttendee.trim()) return;
        onAddUnregistered();
        setGuestEntryOpen(true);
    }

    return (
        <div>
            <div className="grid grid-cols-1 gap-3 border-b border-gray-100 pb-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_12rem_13rem] lg:items-end">
                <Input
                    icon={Search}
                    label="Find a member"
                    placeholder="Search members by name"
                    value={search}
                    onChange={(event) => handleSearchChange(event.target.value)}
                />

                <Select
                    label="Category"
                    value={categoryFilter}
                    onChange={(event) =>
                        handleCategoryChange(event.target.value)
                    }
                    options={[
                        { value: "Adult", label: "Adults" },
                        { value: "Youth", label: "Youth" },
                        { value: "Teenager", label: "Teenagers" },
                        { value: "Children", label: "Children" },
                    ]}
                    placeholder="All categories"
                />

                <Select
                    label="Sort by"
                    value={sortBy}
                    onChange={(event) =>
                        handleSortChange(event.target.value)
                    }
                    options={[
                        { value: "name", label: "Member name" },
                        { value: "status", label: "Attendance status" },
                    ]}
                />
            </div>

            {/* Desktop */}
            <div className="mt-5 hidden overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm md:block">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(11rem,14rem)] border-b border-gray-200 bg-gray-50 px-5 py-3 text-xs font-medium uppercase tracking-wide text-gray-500">
                    <span>Member</span>
                    <span>Attendance</span>
                </div>

                {paginatedMembers.map((member) => (
                    <div
                        key={member.id}
                        className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(11rem,14rem)] items-center gap-6 border-b border-gray-100 px-5 py-4 transition-colors hover:bg-gray-50/70 last:border-b-0"
                    >
                        <MemberIdentity member={member} />

                        <AttendanceControls
                            status={attendance[member.id]}
                            onChange={(nextStatus) =>
                                onStatusChange(member.id, nextStatus)
                            }
                        />
                    </div>
                ))}

                {!members.length && (
                    <div className="p-6">
                        <EmptyState
                            icon={Users}
                            title="No members found"
                            description="Try a different name search."
                        />
                    </div>
                )}
            </div>

            {/* Mobile */}
            <div className="mt-5 grid gap-3 md:hidden">
                {paginatedMembers.map((member) => (
                    <div
                        key={member.id}
                        className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md"
                    >
                        <div className="space-y-3">
                            <MemberIdentity member={member} />

                            <MobileAttendanceControls
                                status={attendance[member.id]}
                                onChange={(nextStatus) =>
                                    onStatusChange(member.id, nextStatus)
                                }
                            />
                        </div>
                    </div>
                ))}

                {!members.length && (
                    <EmptyState
                        icon={Users}
                        title="No members found"
                        description="Try a different name search."
                    />
                )}
            </div>

            <Pagination
                page={page}
                pageSize={pageSize}
                totalItems={members.length}
                itemLabel="members"
                onPrev={() => setCurrentPage((current) => Math.max(1, Math.min(current, totalPages) - 1))}
                onNext={() => setCurrentPage((current) => Math.min(totalPages, Math.min(current, totalPages) + 1))}
            />

            <section className="mt-5 overflow-hidden rounded-xl border border-gray-200">
                <button
                    type="button"
                    onClick={() => setGuestEntryOpen((isOpen) => !isOpen)}
                    aria-expanded={guestEntryOpen}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gray-50 cursor-pointer"
                >
                    <span className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#154d78]/10 text-[#154d78]">
                            <UserPlus className="h-4 w-4" />
                        </span>
                        <span>
                            <span className="block text-sm font-semibold text-gray-900">
                                Add an unregistered attendee
                            </span>
                            <span className="mt-0.5 block text-xs text-gray-500">
                                {unregistered.length
                                    ? `${unregistered.length} added as present`
                                    : "For guests not listed in the member directory"}
                            </span>
                        </span>
                    </span>
                    <ChevronDown
                        className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${
                            guestEntryOpen ? "rotate-180" : ""
                        }`}
                    />
                </button>

                {guestEntryOpen && (
                    <div className="space-y-3 border-t border-gray-100 bg-gray-50/60 p-4">
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <Input
                                aria-label="Unregistered attendee name"
                                placeholder="Enter attendee name"
                                value={newAttendee}
                                onChange={(event) =>
                                    onNewAttendeeChange(event.target.value)
                                }
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                        event.preventDefault();
                                        addGuest();
                                    }
                                }}
                            />
                            <Button
                                type="button"
                                onClick={addGuest}
                                disabled={!newAttendee.trim()}
                            >
                                <UserPlus className="h-4 w-4" />
                                Add as present
                            </Button>
                        </div>

                        {unregistered.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                                {unregistered.map((attendee) => (
                                    <span
                                        key={attendee.id}
                                        className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700"
                                    >
                                        {attendee.name}
                                        <button
                                            type="button"
                                            aria-label={`Remove ${attendee.name}`}
                                            onClick={() =>
                                                onRemoveUnregistered(attendee.id)
                                            }
                                            className="rounded p-0.5 text-gray-400 transition hover:bg-red-50 hover:text-[#9e263b] cursor-pointer"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </section>
        </div>
    );
}

function MemberIdentity({ member }) {
    const initials = getInitials(memberName(member));

    return (
        <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#154d78]/10 text-sm font-medium text-[#154d78]">
                {initials}
            </div>

            <div className="min-w-0">
                <p className="truncate font-medium text-gray-900">
                    {memberName(member)}
                </p>

                <p className="mt-0.5 text-xs font-normal text-gray-500">
                    {member.category || "Member"}
                </p>
            </div>
        </div>
    );
}

function AttendanceControls({ status, onChange }) {
    const currentStatus = status || "not-recorded";

    const toggleStatus = (nextStatus) => {
        if (currentStatus === nextStatus) {
            onChange("not-recorded");
        } else {
            onChange(nextStatus);
        }
    };

    return (
        <div className="flex w-full gap-2">
            <AttendanceButton
                label="Present"
                active={currentStatus === "present"}
                type="present"
                onClick={() => toggleStatus("present")}
            />

            <AttendanceButton
                label="Absent"
                active={currentStatus === "absent"}
                type="absent"
                onClick={() => toggleStatus("absent")}
            />
        </div>
    );
}


function AttendanceButton({
    label,
    active,
    type,
    onClick,
}) {
    const isPresent = type === "present";

    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={`${`flex min-h-10 flex-1 items-center justify-center rounded-lg border px-3 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#154d78]/20 ${
                active
                    ? isPresent
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-red-600 bg-red-600 text-white"
                    : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
            }`} cursor-pointer`}
        >
            {label}
        </button>
    );
}


function MobileAttendanceControls({ status, onChange }) {
    const currentStatus = status || "not-recorded";

    const toggleStatus = (nextStatus) => {
        if (currentStatus === nextStatus) {
            onChange("not-recorded");
        } else {
            onChange(nextStatus);
        }
    };

    return (
        <div className="grid w-full grid-cols-2 gap-2">
            <button
                type="button"
                aria-label={
                    currentStatus === "present"
                        ? "Present. Click to clear"
                        : "Mark present"
                }
                aria-pressed={currentStatus === "present"}
                onClick={() => toggleStatus("present")}
                className={`${`flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-[#154d78]/20 ${
                    currentStatus === "present"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-gray-200 bg-gray-50 text-gray-400 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-600"
                }`} cursor-pointer`}
            >
                <Check
                    className="h-4 w-4"
                    strokeWidth={2.5}
                />
                <span>Present</span>
            </button>

            <button
                type="button"
                aria-label={
                    currentStatus === "absent"
                        ? "Absent. Click to clear"
                        : "Mark absent"
                }
                aria-pressed={currentStatus === "absent"}
                onClick={() => toggleStatus("absent")}
                className={`${`flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-[#154d78]/20 ${
                    currentStatus === "absent"
                        ? "border-red-600 bg-red-600 text-white"
                        : "border-gray-200 bg-gray-50 text-gray-400 hover:border-red-300 hover:bg-red-50 hover:text-red-600"
                }`} cursor-pointer`}
            >
                <X
                    className="h-4 w-4"
                    strokeWidth={2.5}
                />
                <span>Absent</span>
            </button>
        </div>
    );
}

function getInitials(name) {
    return name
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase();
}
