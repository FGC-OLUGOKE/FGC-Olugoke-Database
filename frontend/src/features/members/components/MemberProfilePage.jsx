import {
  ArrowLeft,
  MoreVertical,
  Pencil,
  Shield,
  ShieldOff,
  Trash2,
  UserMinus,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import Avatar from "../../../components/ui/Avatar";
import Badge from "../../../components/ui/Badge";
import DropdownMenu, {
  DropdownMenuItem,
} from "../../../components/ui/DropdownMenu";
import MemberAttendanceCalendar from "./MemberAttendanceCalendar";

function InfoCard({ title, children }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

function InfoField({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-gray-500">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium text-gray-900">
        {value || "—"}
      </dd>
    </div>
  );
}

export default function MemberProfilePage({
  member,
  onEdit,
  onDelete,
  onRemoveFromDepartment,
  onPromoteToAdmin,
  onDemoteToMember,
  showSundaySchoolAttendance,
}) {
  const navigate = useNavigate();

  if (!member) return null;

  const formattedDate = member.dateJoined
    ? new Date(member.dateJoined).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;
  return (
    <div className="space-y-4 sm:space-y-6">
      <button
        type="button"
        onClick={() => navigate("/members")}
        className="inline-flex items-center gap-2 rounded-lg py-2 text-sm font-semibold text-gray-600 transition hover:text-[#154d78] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#154d78]/40 cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to members
      </button>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="relative flex flex-col gap-5 bg-gradient-to-r from-[#154d78]/[0.07] via-white to-white p-4 sm:flex-row sm:items-center sm:justify-start sm:p-7">
          <div className="flex w-full min-w-0 items-start gap-3 pr-12 sm:items-center sm:gap-4 sm:pr-14">
            <Avatar
              firstName={member.firstName}
              lastName={member.lastName}
              photoUrl={member.photoUrl}
              className="h-16 w-16 shrink-0 text-xl ring-4 ring-white shadow-sm sm:h-20 sm:w-20 sm:text-2xl"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#154d78]">
                Member profile
              </p>
              <h1 className="mt-1 break-words text-lg font-semibold leading-tight tracking-tight text-gray-900 sm:text-2xl">
                {member.title} {member.firstName} {member.lastName}
              </h1>
              <p className="mt-1 break-words text-sm text-gray-600">
                {member.departments?.join(", ") || "Not assigned to a department"}
              </p>
              <div className="mt-2 sm:mt-3">
                <Badge tone={member.status === "Active" ? "active" : "inactive"}>
                  {member.status || "Status unavailable"}
                </Badge>
              </div>
            </div>
          </div>
          {(onEdit ||
            onPromoteToAdmin ||
            onDemoteToMember ||
            onRemoveFromDepartment ||
            onDelete) && (
            <div className="absolute right-4 top-4 sm:right-7 sm:top-7">
              <DropdownMenu
                width={224}
                trigger={
                  <button
                    type="button"
                    aria-label="Member actions"
                    title="Member actions"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 shadow-sm transition hover:border-[#154d78]/30 hover:bg-[#154d78]/5 hover:text-[#154d78] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#154d78]/40 cursor-pointer"
                  >
                    <MoreVertical className="h-5 w-5" aria-hidden="true" />
                  </button>
                }
              >
                {(close) => (
                  <div className="py-1">
                    {onEdit && (
                      <DropdownMenuItem
                        icon={Pencil}
                        label="Edit member"
                        onClick={() => {
                          close();
                          onEdit(member);
                        }}
                      />
                    )}
                    {onPromoteToAdmin && (
                      <DropdownMenuItem
                        icon={Shield}
                        label="Make admin"
                        onClick={() => {
                          close();
                          onPromoteToAdmin(member);
                        }}
                      />
                    )}
                    {onDemoteToMember && (
                      <DropdownMenuItem
                        icon={ShieldOff}
                        label="Remove admin"
                        variant="danger"
                        onClick={() => {
                          close();
                          onDemoteToMember(member);
                        }}
                      />
                    )}
                    {onRemoveFromDepartment && (
                      <DropdownMenuItem
                        icon={UserMinus}
                        label="Remove from department"
                        variant="danger"
                        onClick={() => {
                          close();
                          onRemoveFromDepartment(member);
                        }}
                      />
                    )}
                    {onDelete && (
                      <DropdownMenuItem
                        icon={Trash2}
                        label="Delete member"
                        variant="danger"
                        onClick={() => {
                          close();
                          onDelete(member);
                        }}
                      />
                    )}
                  </div>
                )}
              </DropdownMenu>
            </div>
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <InfoCard title="Personal information">
          <InfoField label="Gender" value={member.gender} />
          <InfoField label="Category" value={member.category} />
          <InfoField label="Marital status" value={member.maritalStatus} />
          <InfoField label="Date of birth" value={member.dateOfBirth} />
        </InfoCard>

        <InfoCard title="Contact information">
          <InfoField label="Email" value={member.email} />
          <InfoField label="Phone" value={member.phone} />
          <InfoField label="Address" value={member.address} />
        </InfoCard>

        <InfoCard title="Church information">
          <InfoField
            label="Department"
            value={member.departments?.join(", ")}
          />
          <InfoField label="Status" value={member.status} />
          <InfoField label="Date joined" value={formattedDate} />
        </InfoCard>

        <InfoCard title="Spiritual information">
          <InfoField label="Baptized" value={member.baptized ? "Yes" : "No"} />
          <InfoField label="Worker" value={member.worker ? "Yes" : "No"} />
        </InfoCard>
      </div>

      <div className="mx-auto w-full lg:max-w-3xl">
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <MemberAttendanceCalendar
            key={member.id}
            memberId={member.id}
            isOpen
            showSundaySchool={showSundaySchoolAttendance}
          />
        </div>
      </div>
    </div>
  );
}
