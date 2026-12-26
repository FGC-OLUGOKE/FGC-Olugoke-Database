
import { CalendarPlus, ClipboardList, Phone } from "lucide-react";
import { NavLink } from "react-router-dom";

const links = [
  { to: "/attendance", label: "Record attendance", icon: CalendarPlus, end: true },
  { to: "/attendance/sessions", label: "Sessions & history", icon: ClipboardList },
  { to: "/attendance/follow-ups", label: "Follow-up", icon: Phone },
];

export default function AttendanceNavigation() {
  return (
    <nav
      aria-label="Attendance navigation"
      className="flex flex-wrap items-center gap-2 border-b border-gray-200 pb-4"
    >
      {links.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              isActive
                ? "bg-[#154d78] text-white shadow-sm"
                : "text-gray-600 hover:bg-gray-100 hover:text-[#154d78]"
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
