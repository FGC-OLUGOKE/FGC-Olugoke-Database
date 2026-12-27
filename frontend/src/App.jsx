
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./features/auth/AuthContext";
import LoginPage from "./features/auth/LoginPage";
import ForgotPasswordPage from "./features/auth/ForgotPasswordPage";
import ResetPasswordPage from "./features/auth/ResetPasswordPage";
import ChangePasswordPage from "./features/auth/ChangePasswordPage";
import Layout from "./components/layout/Layout";
import ComingSoon from "./components/layout/ComingSoon";
import { NAV_ITEMS } from "./components/layout/navigation";
import DashboardPage from "./features/dashboard/DashboardPage";
import MembersPage from "./features/members/MembersPage";
import DepartmentsPage from "./features/departments/DepartmentsPage";
import BirthdaysPage from "./features/birthdays/BirthdaysPage";
import ReportsPage from "./features/reports/ReportsPage";
import ApprovalRequestsPage from "./features/approvals/ApprovalRequestsPage";
import AttendancePage from "./features/attendance/AttendancePage";
import AttendanceSessionsPage from "./features/attendance/AttendanceSessionsPage";
import AttendanceFollowUpPage from "./features/attendance/AttendanceFollowUpPage";
import AttendanceHistoryDetailPage from "./features/attendance/AttendanceHistoryDetailPage";
import SundaySchoolPage from "./features/sunday-school/SundaySchoolPage";
import SundaySchoolSessionPage from "./features/sunday-school/SundaySchoolSessionPage";
import LogsPage from "./features/activity-logs/LogsPage.jsx";
import ProfilePage from "./features/profile/ProfilePage";
import MyDepartmentPage from "./features/departments/MyDepartmentPage";
import { ToastProvider } from "./components/ui/ToastProvider";
import {
  isSuperAdmin,
  isCategoryAdmin,
  isPastorate,
  isDepartmentAdmin,
  isSundaySchoolTeacher,
} from "./lib/permissions";

export default function App() {
  const { user, isLoading } = useAuth();

  if (isLoading) return null;

  if (!user) {
    const path = window.location.pathname;

    if (path === "/forgot-password") return <ForgotPasswordPage />;

    if (path.startsWith("/reset-password/")) {
      const token = decodeURIComponent(path.slice("/reset-password/".length));
      return <ResetPasswordPage token={token} />;
    }

    return <LoginPage />;
  }

  if (user.mustSetPassword) {
    return <ResetPasswordPage firstLogin />;
  }

  const canAccessSundaySchool =
    isSuperAdmin(user) || isSundaySchoolTeacher(user);

  const canAccessAttendance =
    isSuperAdmin(user) || isCategoryAdmin(user) || isPastorate(user);

  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Navigate to="/dashboard" replace />} />

            <Route path="dashboard" element={<DashboardPage />} />

            <Route path="admin/dashboard" element={<DashboardPage />} />

            <Route path="members/:memberId?" element={<MembersPage />} />

            <Route
              path="departments"
              element={
                isSuperAdmin(user) ||
                isPastorate(user) ||
                isDepartmentAdmin(user) ? (
                  <DepartmentsPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="my-department/:departmentId?"
              element={
                isSuperAdmin(user) ||
                isPastorate(user) ||
                isDepartmentAdmin(user) ? (
                  <MyDepartmentPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route path="birthdays" element={<BirthdaysPage />} />

            <Route
              path="attendance"
              element={
                canAccessAttendance ? (
                  <AttendancePage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="attendance/history"
              element={
                canAccessAttendance ? (
                  <Navigate to="/attendance/sessions" replace />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="attendance/sessions"
              element={
                canAccessAttendance ? (
                  <AttendanceSessionsPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="attendance/follow-ups"
              element={
                canAccessAttendance ? (
                  <AttendanceFollowUpPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="attendance/history/:sessionId"
              element={
                canAccessAttendance ? (
                  <AttendanceHistoryDetailPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="sunday-school"
              element={
                canAccessSundaySchool ? (
                  <SundaySchoolPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="sunday-school/sessions/:sessionId"
              element={
                canAccessSundaySchool ? (
                  <SundaySchoolSessionPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route path="reports" element={<ReportsPage />} />

            <Route
              path="logs"
              element={
                isSuperAdmin(user) ? (
                  <LogsPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="approvals"
              element={
                isSuperAdmin(user) ||
                isCategoryAdmin(user) ||
                isPastorate(user) ? (
                  <ApprovalRequestsPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route
              path="admin"
              element={
                isSuperAdmin(user) ? (
                  <ApprovalRequestsPage />
                ) : (
                  <Navigate to="/dashboard" replace />
                )
              }
            />

            <Route path="profile" element={<ProfilePage />} />

            <Route
              path="change-password"
              element={<ChangePasswordPage />}
            />

            {NAV_ITEMS.filter((item) => !item.implemented).map((item) => (
              <Route
                key={item.path}
                path={item.path}
                element={<ComingSoon title={item.label} />}
              />
            ))}
          </Route>
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}
