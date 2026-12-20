
import { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Navbar from "./Navbar";
import Sidebar from "./Sidebar";
import MobileNav from "./MobileNav";
import PageContainer from "./PageContainer";
import { useAuth } from "../../features/auth/AuthContext";
import {
  getRoleLabel,
  isSundaySchoolTeacher,
} from "../../lib/permissions";

const SIDEBAR_WIDTH_PX = 240;
const TOGGLE_SIZE_PX = 28;

export default function Layout() {
  const { user } = useAuth();
  const location = useLocation();

  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const isTeacher = isSundaySchoolTeacher(user);

  const teacherAllowedPaths = [
    "/sunday-school",
    "/profile",
    "/change-password",
  ];

  if (isTeacher) {
    const isAllowed = teacherAllowedPaths.some(
      (path) =>
        location.pathname === path ||
        location.pathname.startsWith(`${path}/`),
    );

    if (!isAllowed) {
      return <Navigate to="/sunday-school" replace />;
    }

    return (
      <main className="min-h-screen bg-gray-50">
        <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar
        adminName={user?.name}
        adminPhotoUrl={user?.photoUrl}
        adminRole={getRoleLabel(user)}
        onMenuClick={() => setIsMobileNavOpen(true)}
      />

      <div className="relative">
        <Sidebar isOpen={isSidebarOpen} />

        <button
          type="button"
          onClick={() => setIsSidebarOpen((prev) => !prev)}
          aria-label={isSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          style={{
            left: isSidebarOpen
              ? `${SIDEBAR_WIDTH_PX - TOGGLE_SIZE_PX / 2}px`
              : "8px",
          }}
          className="fixed top-20 z-30 hidden h-7 w-7 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-sm transition-[left] duration-200 ease-out hover:text-[#154d78] hover:shadow md:flex"
        >
          {isSidebarOpen ? (
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
          )}
        </button>

        <div
          className={`min-w-0 transition-[margin-left] duration-200 ease-out ${
            isSidebarOpen ? "md:ml-60" : "md:ml-0"
          }`}
        >
          <PageContainer>
            <Outlet />
          </PageContainer>
        </div>
      </div>

      <MobileNav
        isOpen={isMobileNavOpen}
        onClose={() => setIsMobileNavOpen(false)}
      />
    </div>
  );
}
