import { Pencil, Trash2, UserMinus, X, Shield, ShieldOff } from "lucide-react";

import Drawer from "../../../components/ui/Drawer";
import Badge from "../../../components/ui/Badge";
import Button from "../../../components/ui/Button";
import Avatar from "../../../components/ui/Avatar";
import MemberAttendanceCalendar from "./MemberAttendanceCalendar";

/**
 * MemberDetailsDrawer
 *
 * Right-side profile drawer (full-width on mobile), opened by
 * clicking a member anywhere in the app.
 *
 * Props:
 * - member                  (object|null)
 * - isOpen                  (bool)
 * - onClose                 (fn)
 * - onEdit                  (fn, optional)  (member) => void
 * - onDelete                (fn, optional)  (member) => void
 * - onRemoveFromDepartment  (fn, optional)  (member) => void
 * - onPromoteToAdmin        (fn, optional)  (member) => void
 * - onDemoteToMember        (fn, optional)  (member) => void
 */

export default function MemberDetailsDrawer({
  member,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onRemoveFromDepartment,
  onPromoteToAdmin,
  onDemoteToMember,
  showSundaySchoolAttendance = false,
}) {
  if (!member) return null;

  const hasActions =
    onEdit ||
    onDelete ||
    onRemoveFromDepartment ||
    onPromoteToAdmin ||
    onDemoteToMember;

  const formattedDate = member.dateJoined
    ? new Date(member.dateJoined).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel={`${member.firstName} ${member.lastName} member details`}
      desktopModal
      widthClass="md:max-w-5xl"
    >
      <div className="flex h-full flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Close button */}
          <div className="flex justify-end px-5 pt-4">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close member details"
              className="flex h-9 w-9 items-center justify-center rounded-full text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-300 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Profile header */}
          <div className="flex flex-col items-center gap-3 border-b border-gray-100 px-5 pb-6 text-center">
            <Avatar
              firstName={member.firstName}
              lastName={member.lastName}
              photoUrl={member.photoUrl}
              className="h-20 w-20 text-2xl"
            />

            <div>
              <p className="text-lg font-semibold text-gray-900">
                {member.title} {member.firstName} {member.lastName}
              </p>

              <p className="text-sm text-gray-500">
                {member.departments?.join(", ") || "Not Assigned"}
              </p>
            </div>

            <Badge tone={member.status === "Active" ? "active" : "inactive"}>
              {member.status}
            </Badge>
          </div>

          <Section title="Personal Information">
            <Field label="Gender" value={member.gender} />
            <Field label="Category" value={member.category} />
            <Field label="Marital Status" value={member.maritalStatus} />
          </Section>

          <Section title="Contact Information">
            <Field label="Email" value={member.email} />
            <Field label="Phone" value={member.phone} />
            <Field label="Address" value={member.address} />
          </Section>

          <Section title="Church Information">
            <Field
              label="Department"
              value={member.departments?.join(", ")}
            />
            <Field label="Status" value={member.status} />
            <Field label="Date Joined" value={formattedDate || "-"} />
          </Section>

          <Section title="Spiritual Information">
            <Field
              label="Baptized"
              value={member.baptized ? "Yes" : "No"}
            />
          </Section>

          <MemberAttendanceCalendar
            key={member.id}
            memberId={member.id}
            isOpen={isOpen}
            showSundaySchool={showSundaySchoolAttendance}
          />
        </div>

        {hasActions && (
          <div className="flex shrink-0 flex-wrap gap-2 border-t border-gray-100 bg-white px-5 py-4">
            {onEdit && (
              <Button
                variant="secondary"
                onClick={() => onEdit(member)}
                className="flex-1"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Member
              </Button>
            )}

            {onDelete && (
              <Button
                variant="danger"
                onClick={() => onDelete(member)}
                className="flex-1"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Member
              </Button>
            )}

            {onRemoveFromDepartment && (
              <Button
                variant="danger"
                onClick={() => onRemoveFromDepartment(member)}
                className="flex-1"
              >
                <UserMinus className="h-3.5 w-3.5" />
                Remove from Department
              </Button>
            )}

            {onPromoteToAdmin && (
              <Button
                variant="primary"
                onClick={() => onPromoteToAdmin(member)}
                className="flex-1"
              >
                <Shield className="h-3.5 w-3.5" />
                Make Admin
              </Button>
            )}

            {onDemoteToMember && (
              <Button
                variant="warning"
                onClick={() => onDemoteToMember(member)}
                className="flex-1"
              >
                <ShieldOff className="h-3.5 w-3.5" />
                Remove Admin
              </Button>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}

function Section({ title, children }) {
  return (
    <div className="border-b border-gray-100 px-5 py-4 last:border-b-0">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-400">
        {title}
      </h3>

      <dl className="space-y-2.5">{children}</dl>
    </div>
  );
}

function Field({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-right font-medium text-gray-900">
        {value || "—"}
      </dd>
    </div>
  );
}
