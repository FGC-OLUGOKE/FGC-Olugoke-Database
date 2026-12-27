
import { CalendarPlus, ClipboardList, Phone } from "lucide-react";
import { NavLink } from "react-router-dom";

const links = [
  {
    to: "/attendance",
    label: "Record attendance",
    mobileLabel: "Record",
    icon: CalendarPlus,
    end: true,
  },
  {
    to: "/attendance/sessions",
    label: "Sessions & history",
    mobileLabel: "Sessions",
    icon: ClipboardList,
  },
  {
    to: "/attendance/follow-ups",
    label: "Follow-up",
    mobileLabel: "Follow-up",
    icon: Phone,
  },
];

export default function AttendanceNavigation({ onRecordClick }) {
  return (
    <nav
      aria-label="Attendance navigation"
      className="grid w-full grid-cols-3 gap-1 border-b border-gray-200 pb-3 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:pb-4"
    >
      {links.map(({ to, label, mobileLabel, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={to === "/attendance" ? onRecordClick : undefined}
          aria-label={label}
          title={label}
          className={({ isActive }) =>
            `flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-center text-[11px] font-semibold leading-tight transition-colors sm:min-h-10 sm:flex-row sm:gap-2 sm:px-4 sm:text-sm ${
              isActive
                ? "bg-[#154d78] text-white shadow-sm"
                : "text-gray-700 hover:bg-gray-100 hover:text-[#154d78] sm:hover:bg-[#154d78] sm:hover:text-white"
            } cursor-pointer`
          }
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate sm:hidden">{mobileLabel}</span>
          <span className="hidden sm:inline">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
