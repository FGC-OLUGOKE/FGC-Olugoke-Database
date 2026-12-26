
import { apiRequest, clearGetCache } from "../../lib/apiClient";

const BASE_URL = "/attendance/sessions/";

const TYPE_TO_SERVICE = {
  "sunday-service": "sunday",
  "bible-study": "tuesday",
  "prayer-meeting": "thursday",
  "special": "special",
};

const SERVICE_TO_TYPE = {
  sunday: "sunday-service",
  tuesday: "bible-study",
  thursday: "prayer-meeting",
  special: "special",
};

const CHECKPOINT_TO_STAGE = {
  "pre-sermon": "pre_sermon",
  "post-sermon": "post_sermon",
};

const STAGE_TO_CHECKPOINT = {
  pre_sermon: "pre-sermon",
  post_sermon: "post-sermon",
};

function normalizeMember(member) {
  return {
    id: member.id,
    firstName: member.first_name,
    lastName: member.last_name,
    category: member.category,
  };
}

async function normalizeSession(session) {
  const attendance = {};

  const guests = (session.guests || []).map((guest) => ({
    id: guest.id,
    name: guest.full_name,
    notes: guest.notes,
  }));

  for (const entry of session.entries || []) {
    attendance[entry.member.id] = entry.status;
  }

  const memberTotals = await getSessionMembers(session.id);

  const type = SERVICE_TO_TYPE[session.service_type] || session.service_type;
  const checkpoint = STAGE_TO_CHECKPOINT[session.stage] || "";

  const eventName =
    session.title ||
    (type === "sunday-service"
      ? `Sunday Service - ${checkpoint === "pre-sermon" ? "Pre-Sermon" : "Post-Sermon"}`
      : type === "bible-study"
        ? "Tuesday Bible Study"
        : type === "prayer-meeting"
          ? "Thursday Prayer Meeting"
          : "Special Programme");

  return {
    ...session,
    type,
    checkpoint,
    eventName,
    attendance,
    unregisteredAttendees: guests,
    totals: {
      total: memberTotals.totalMembers + guests.length,
      present: memberTotals.present + guests.length,
      absent: memberTotals.absent,
      notRecorded: memberTotals.notRecorded,
    },
    status: session.status,
    createdAt: session.created_at,
    updatedAt: session.updated_at,
    submittedAt: session.submitted_at,
  };
}

function buildSessionPayload(payload) {
  const serviceType = TYPE_TO_SERVICE[payload.type];

  if (!serviceType) {
    throw new Error("Invalid attendance type.");
  }

  return {
    date: payload.date,
    service_type: serviceType,
    stage:
      serviceType === "sunday"
        ? CHECKPOINT_TO_STAGE[payload.checkpoint]
        : "not_applicable",
    title: serviceType === "special" ? payload.eventName || "" : "",
    notes: payload.notes || "",
  };
}

function buildSavePayload(payload) {
  return {
    ...buildSessionPayload(payload),
    attendance: payload.attendance || {},
    unregisteredAttendees: payload.unregisteredAttendees || [],
  };
}

export async function getAttendanceHistory() {
  const response = await apiRequest(BASE_URL, { cache: true });
  const sessions = Array.isArray(response) ? response : response.results || [];

  return Promise.all(sessions.map(normalizeSession));
}

export async function getAttendanceSession(sessionId) {
  const session = await apiRequest(`${BASE_URL}${sessionId}/`);
  return normalizeSession(session);
}

export async function getSessionMembers(sessionId, search = "") {
  const query = search ? `?search=${encodeURIComponent(search)}` : "";

  const response = await apiRequest(
    `${BASE_URL}${sessionId}/members/${query}`,
    { cache: true },
  );

  return {
    totalMembers: response.total_members,
    present: response.present,
    absent: response.absent,
    notRecorded: response.not_recorded,
    members: response.members.map((member) => ({
      ...normalizeMember(member),
      attendanceStatus: member.attendance_status.replace("_", "-"),
    })),
  };
}

export async function createAttendanceSession(payload) {
  const session = await apiRequest(BASE_URL, {
    method: "POST",
    body: JSON.stringify(buildSavePayload(payload)),
  });

  clearGetCache();

  return getAttendanceSession(session.id);
}

export async function updateAttendanceSession(sessionId, changes) {
  const current = await getAttendanceSession(sessionId);

  if (current.status === "submitted" || current.status === "locked") {
    throw new Error("This attendance session is locked and cannot be edited.");
  }

  const updated = await apiRequest(`${BASE_URL}${sessionId}/`, {
    method: "PATCH",
    body: JSON.stringify(buildSavePayload({
      ...current,
      ...changes,
    })),
  });

  clearGetCache();

  return getAttendanceSession(updated.id);
}

export async function submitAttendanceSession(sessionId) {
  const session = await apiRequest(`${BASE_URL}${sessionId}/submit/`, {
    method: "POST",
  });

  clearGetCache();
  return normalizeSession(session);
}

export async function reopenAttendanceSession(sessionId, durationHours = 4) {
  const session = await apiRequest(`${BASE_URL}${sessionId}/reopen/`, {
    method: "POST",
    body: JSON.stringify({ duration_hours: durationHours }),
  });

  clearGetCache();
  return normalizeSession(session);
}

export async function deleteAttendanceSession(sessionId) {
  await apiRequest(`${BASE_URL}${sessionId}/`, {
    method: "DELETE",
  });

  clearGetCache();
}

export function getAttendanceFollowUps() {
  return apiRequest("/attendance/follow-ups/");
}

export function recordAttendanceFollowUp(payload) {
  return apiRequest("/attendance/follow-ups/", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
