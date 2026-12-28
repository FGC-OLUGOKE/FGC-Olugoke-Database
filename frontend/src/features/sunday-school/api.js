
import { apiRequest } from "../../lib/apiClient";

const CLASSES_URL = "/sunday-school/classes/";
const SESSIONS_URL = "/sunday-school/sessions/";

function toList(data) {
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.results) ? data.results : [];
}

// Classes

export async function getSundaySchoolClasses() {
  const data = await apiRequest(CLASSES_URL);
  return toList(data);
}

export function createSundaySchoolClass(data) {
  return apiRequest(CLASSES_URL, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function updateSundaySchoolClass(classId, data) {
  return apiRequest(
    `${CLASSES_URL}${encodeURIComponent(classId)}/`,
    {
      method: "PATCH",
      body: JSON.stringify(data),
    },
  );
}

export function archiveSundaySchoolClass(classId) {
  return updateSundaySchoolClass(classId, { is_active: false });
}

export function getSundaySchoolClassRoster(classId) {
  return apiRequest(
    `${CLASSES_URL}${encodeURIComponent(classId)}/roster/`,
  );
}

// Teachers

export function assignSundaySchoolTeacher(classId, teacherId) {
  return apiRequest(
    `${CLASSES_URL}${encodeURIComponent(classId)}/teachers/`,
    {
      method: "POST",
      body: JSON.stringify({ teacher_id: teacherId }),
    },
  );
}

export function removeSundaySchoolTeacher(classId, teacherId) {
  return apiRequest(
    `${CLASSES_URL}${encodeURIComponent(classId)}/teachers/remove/`,
    {
      method: "POST",
      body: JSON.stringify({ teacher_id: teacherId }),
    },
  );
}

// Enrollments

export function enrollMemberInSundaySchool(classId, memberId) {
  return apiRequest(
    `${CLASSES_URL}${encodeURIComponent(classId)}/enrollments/`,
    {
      method: "POST",
      body: JSON.stringify({ member_id: memberId }),
    },
  );
}

export function transferMembersToSundaySchoolClass(
  destinationClassId,
  { sourceClassId, memberIds, transferTeacher = false },
) {
  return apiRequest(
    `${CLASSES_URL}${encodeURIComponent(destinationClassId)}/transfers/`,
    {
      method: "POST",
      body: JSON.stringify({
        source_class_id: sourceClassId,
        member_ids: memberIds,
        transfer_teacher: transferTeacher,
      }),
    },
  );
}

// Attendance sessions

export async function getSundaySchoolSessions() {
  const data = await apiRequest(SESSIONS_URL);
  return toList(data);
}

export function getSundaySchoolSession(sessionId) {
  return apiRequest(
    `${SESSIONS_URL}${encodeURIComponent(sessionId)}/`,
  );
}

export function getSundaySchoolSessionRoster(sessionId) {
  return apiRequest(
    `${SESSIONS_URL}${encodeURIComponent(sessionId)}/roster/`,
  );
}

export function createSundaySchoolSession(classId, date) {
  return apiRequest(SESSIONS_URL, {
    method: "POST",
    body: JSON.stringify({
      class_id: classId,
      date,
    }),
  });
}

export function recordSundaySchoolAttendance(
  sessionId,
  memberId,
  status,
) {
  return apiRequest(
    `${SESSIONS_URL}${encodeURIComponent(sessionId)}/entries/`,
    {
      method: "POST",
      body: JSON.stringify({
        member_id: memberId,
        status,
      }),
    },
  );
}

export function addSundaySchoolGuest(sessionId, guest) {
  return apiRequest(
    `${SESSIONS_URL}${encodeURIComponent(sessionId)}/guests/`,
    {
      method: "POST",
      body: JSON.stringify(guest),
    },
  );
}

export function removeSundaySchoolGuest(sessionId, guestId) {
  return apiRequest(
    `${SESSIONS_URL}${encodeURIComponent(sessionId)}/guests/${encodeURIComponent(guestId)}/`,
    {
      method: "DELETE",
    },
  );
}

export function submitSundaySchoolSession(sessionId) {
  return apiRequest(
    `${SESSIONS_URL}${encodeURIComponent(sessionId)}/submit/`,
    {
      method: "POST",
    },
  );
}

export function reopenSundaySchoolSession(sessionId, durationHours = 4) {
  return apiRequest(
    `${SESSIONS_URL}${encodeURIComponent(sessionId)}/reopen/`,
    {
      method: "POST",
      body: JSON.stringify({ duration_hours: durationHours }),
    },
  );
}
