import { apiRequest } from "../../lib/apiClient";
export const getMembers = () => apiRequest("/members/", { cache: true });
export async function getMemberAttendance(memberId, month) {
  const response = await apiRequest(
    `/members/${encodeURIComponent(memberId)}/attendance/?month=${encodeURIComponent(month)}`,
  );

  return {
    churchServices: (response.church_services || []).map((record) => ({
      ...record,
      serviceType: record.service_type,
      sessionStatus: record.session_status,
      effectiveStatus: record.effective_status,
      attendanceStatus: record.attendance_status,
    })),
    sundaySchool: (response.sunday_school || []).map((record) => ({
      ...record,
      sessionStatus: record.session_status,
      effectiveStatus: record.effective_status,
      attendanceStatus: record.attendance_status,
    })),
    sundaySchoolAvailable: response.sunday_school_available,
  };
}
export const createMember = (data) => apiRequest("/members/", { method: "POST", body: JSON.stringify(data) });
export const updateMember = (id, data) => apiRequest(`/members/${id}/`, { method: "PATCH", body: JSON.stringify(data) });
export const deleteMember = (id) => apiRequest(`/members/${id}/`, { method: "DELETE" });
export const assignMemberToDepartment = (memberId, departmentName) => apiRequest(`/members/${memberId}/departments/`, { method: "PATCH", body: JSON.stringify({ add: departmentName }) });
export const removeMemberFromDepartment = (memberId, departmentName) => apiRequest(`/members/${memberId}/departments/`, { method: "PATCH", body: JSON.stringify({ remove: departmentName }) });
export const promoteMemberToAdmin = (data) => apiRequest("/users/promote_member/", { method: "POST", body: JSON.stringify(data) });
export const demoteAdminToMember = (data) => apiRequest("/users/demote_admin/", { method: "POST", body: JSON.stringify(data) });
