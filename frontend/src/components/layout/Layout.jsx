
import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, LogOut, User } from "lucide-react";
import Navbar from "./Navbar";
import Sidebar from "./Sidebar";
import MobileNav from "./MobileNav";
import PageContainer from "./PageContainer";
import Logo from "../../assets/logo.svg";
import Avatar from "../ui/Avatar";
import ConfirmDialog from "../ui/ConfirmDialog";
import DropdownMenu, { DropdownMenuItem } from "../ui/DropdownMenu";
import { useAuth } from "../../features/auth/AuthContext";
import {
  getRoleLabel,
  isSundaySchoolTeacherOnly,
} from "../../lib/permissions";

const SIDEBAR_WIDTH_PX = 240;
const TOGGLE_SIZE_PX = 28;

export default function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [showTeacherLogoutConfirm, setShowTeacherLogoutConfirm] =
    useState(false);

  const isTeacher = isSundaySchoolTeacherOnly(user);
  const teacherName = user?.name || "Teacher";

  async function handleTeacherLogout() {
    await logout();
  }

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
      <div className="min-h-screen bg-gray-50">
        <header className="sticky top-0 z-40 w-full bg-[#154d78] shadow-sm">
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 md:px-8">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
              <img src={Logo} alt="FGC Olugoke logo" />
            </div>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[15px] font-semibold text-white">
                FGC Olugoke
              </p>
              <p className="truncate text-xs text-white/60">Members Record</p>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-3">
              <div className="hidden text-right leading-tight sm:block">
                <p className="truncate text-sm font-medium text-white">
                  {teacherName}
                </p>
                <p className="truncate text-xs text-white/60">
                  {getRoleLabel(user)}
                </p>
              </div>
              <DropdownMenu
                width={200}
                trigger={
                  <button
                    type="button"
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white ring-1 ring-white/15 transition-colors hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white/30"
                    aria-label="User actions"
                  >
                    <Avatar
                      firstName={teacherName.split(/\s+/)[0] || ""}
                      lastName={teacherName.split(/\s+/).slice(1).join(" ")}
                      photoUrl={user?.photoUrl}
                      className="h-9 w-9 text-xs"
                      toneClassName="bg-white/10 text-white"
                    />
                  </button>
                }
              >
                {(close) => (
                  <div className="py-1">
                    <div className="border-b border-gray-100 px-3 py-2 sm:hidden">
                      <p className="truncate text-sm font-semibold text-gray-900">
                        {teacherName}
                      </p>
                      <p className="truncate text-xs text-gray-500">
                        {getRoleLabel(user)}
                      </p>
                    </div>
                    <DropdownMenuItem
                      icon={User}
                      label="View Profile"
                      onClick={() => {
                        close();
                        navigate("/profile");
                      }}
                    />
                    <div className="my-1 border-t border-gray-100" />
                    <DropdownMenuItem
                      icon={LogOut}
                      label="Log Out"
                      variant="danger"
                      onClick={() => {
                        close();
                        setShowTeacherLogoutConfirm(true);
                      }}
                    />
                  </div>
                )}
              </DropdownMenu>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </main>
        <ConfirmDialog
          isOpen={showTeacherLogoutConfirm}
          title="Log Out"
          description="Are you sure you want to log out of your account?"
          confirmLabel="Log Out"
          loadingLabel="Logging out..."
          cancelLabel="Cancel"
          confirmVariant="danger"
          onConfirm={handleTeacherLogout}
          onCancel={() => setShowTeacherLogoutConfirm(false)}
        />
      </div>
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
          className="fixed top-20 z-30 hidden h-7 w-7 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-sm transition-[left] duration-200 ease-out hover:text-[#154d78] hover:shadow md:flex cursor-pointer"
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
