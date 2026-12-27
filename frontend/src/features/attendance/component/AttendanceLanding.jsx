
import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Church,
  HandHeart,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  getLagosDateTime,
  isScheduledTypeAvailable,
} from "../attendanceUtils";

const gatheringDetails = {
  "sunday-service": { day: "Sunday", icon: Church },
  "bible-study": { day: "Tuesday", icon: BookOpen },
  "prayer-meeting": { day: "Thursday", icon: HandHeart },
};

export default function AttendanceLanding({
  attendanceTypes,
  onSelectType,
}) {
  const navigate = useNavigate();
  const [lagosTime, setLagosTime] = useState(getLagosDateTime);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setLagosTime(getLagosDateTime());
    }, 30_000);

    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="space-y-7">
      <header>
        <p className="text-sm font-semibold text-[#154d78]">
          Attendance management
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-gray-900">
          Record attendance
        </h1>
        <p className="mt-2 text-sm text-gray-500">
          Choose a service to begin a new attendance session.
        </p>
      </header>

      <section aria-label="Church services">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {attendanceTypes.map((type) => {
            const details = gatheringDetails[type.id] || {
              day: "Service",
              icon: CalendarDays,
            };
            const Icon = details.icon;
            const isAvailable = isScheduledTypeAvailable(type.id, lagosTime);

            return (
              <button
                key={type.id}
                type="button"
                onClick={() =>
                  isAvailable
                    ? onSelectType(type.id)
                    : navigate(`/attendance/sessions?type=${encodeURIComponent(type.id)}`)
                }
                className="group flex min-h-56 flex-col rounded-2xl border border-gray-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#154d78]/30 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#154d78] cursor-pointer"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#154d78]/10 text-[#154d78]">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">
                    {details.day}
                  </span>
                </div>

                <h2 className="mt-5 text-lg font-semibold text-gray-900">
                  {type.title}
                </h2>
                <p className="mt-1 flex-1 text-sm leading-6 text-gray-500">
                  {isAvailable
                    ? type.description
                    : `New sessions open ${details.day} at 6:00 AM Nigeria time.`}
                </p>

                <span className="mt-5 flex w-full items-center justify-between border-t border-gray-100 pt-4 text-sm font-semibold text-[#154d78]">
                  {isAvailable
                    ? "Start attendance"
                    : "View saved sessions"}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => navigate("/sunday-school")}
            className="group flex min-h-56 flex-col rounded-2xl border border-gray-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#154d78]/30 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#154d78] cursor-pointer"
          >
            <div className="flex w-full items-center justify-between">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#154d78]/10 text-[#154d78]">
                <BookOpen className="h-5 w-5" />
              </span>
              <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">
                Classes
              </span>
            </div>

            <h2 className="mt-5 text-lg font-semibold text-gray-900">
              Sunday School
            </h2>
            <p className="mt-1 flex-1 text-sm leading-6 text-gray-500">
              Manage classes, members and attendance.
            </p>

            <span className="mt-5 flex w-full items-center justify-between border-t border-gray-100 pt-4 text-sm font-semibold text-[#154d78]">
              Open Sunday School
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
