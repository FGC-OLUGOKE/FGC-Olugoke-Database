import { ATTENDANCE_TYPES } from "./attendanceConstants";

export function getLagosDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );

  return {
    date: `${values.year}-${values.month}-${values.day}`,
    weekday: values.weekday,
    hour: Number(values.hour),
  };
}

export function today() {
  return getLagosDateTime().date;
}

export function isScheduledTypeAvailable(typeId, lagosTime = getLagosDateTime()) {
  const scheduledWeekday = {
    "sunday-service": "Sun",
    "bible-study": "Tue",
    "prayer-meeting": "Thu",
  }[typeId];

  return !scheduledWeekday || (
    lagosTime.weekday === scheduledWeekday && lagosTime.hour >= 6
  );
}

export function memberName(member) {
  return (
    `${member.firstName || ""} ${member.lastName || ""}`.trim() ||
    member.name ||
    "Unnamed member"
  );
}

export function labelForType(typeId, checkpoint) {
  const type = ATTENDANCE_TYPES.find((item) => item.id === typeId);

  if (typeId === "sunday-service") {
    return `${type?.title || "Sunday Service"} - ${
      checkpoint === "pre-sermon" ? "Pre-Sermon" : "Post-Sermon"
    }`;
  }

  return type?.title || "Attendance";
}

export function statusLabel(status) {
  if (status === "present") return "Present";
  if (status === "absent") return "Absent";
  return "Not Recorded";
}
