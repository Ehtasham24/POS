import { useEffect, useState } from "react";
import { useNavigate, NavLink, useLocation, useMatch } from "react-router-dom";
import {
  HiOutlineArrowRightOnRectangle,
  HiOutlineSun,
  HiOutlineMoon,
  HiOutlineKey,
  HiOutlineMagnifyingGlass,
  HiOutlineBars3,
  HiOutlineXMark,
} from "react-icons/hi2";
import Logo from "components/Logo";
import { Modal } from "components";
import { useToast } from "components/Toast/ToastContext";
import { useAuth } from "auth/AuthContext";
import useTheme from "hooks/useTheme";
import { apiGet, apiPatch } from "utils/api";
import { ADMIN_TICKETS_CHANGED_EVENT } from "./ticketEvents";
import { inputClass, labelClass } from "./shared";
import PasswordResetRequestsBadge from "./PasswordResetRequestsBadge";
import CommandPalette from "./CommandPalette";
import { NAV_GROUPS } from "./navItems";

// The console's chrome around every /admin/* page (AdminPage.jsx): the side menu, the top bar
// with search (Ctrl+K), and the account actions — theme, change password, log out.

const emptyPasswordForm = { currentPassword: "", newPassword: "", confirmPassword: "" };
const iconButton =
  "flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-surface-muted hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100";

const navItemClass = ({ isActive }) =>
  `group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    isActive ? "bg-white-A700/10 text-white-A700" : "text-gray-400 hover:bg-white-A700/5 hover:text-white-A700"
  }`;

// Tickets with a shop message the admin hasn't read — shown on the Tickets item.
const TICKETS_POLL_MS = 60000;
function useUnreadTickets() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      apiGet("/api/admin/support/unread", { background: true })
        .then((data) => alive && setCount(Number(data?.count) || 0))
        .catch(() => {});
    refresh();
    const interval = setInterval(refresh, TICKETS_POLL_MS);
    window.addEventListener(ADMIN_TICKETS_CHANGED_EVENT, refresh);
    return () => {
      alive = false;
      clearInterval(interval);
      window.removeEventListener(ADMIN_TICKETS_CHANGED_EVENT, refresh);
    };
  }, []);
  return count;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
export const SHORTCUT_LABEL = isMac ? "⌘K" : "Ctrl K";

// This router version's NavLink can't take a render function as children, so the active state
// (for the marker bar and icon color) comes from useMatch, the way NavLink itself decides it.
function NavItem({ item: { to, label, icon: Icon, end = false, countsUnreadTickets }, unreadTickets, onNavigate }) {
  const isActive = !!useMatch({ path: to, end });
  return (
    <NavLink to={to} end={end} className={navItemClass} onClick={onNavigate}>
      {isActive && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-primary-400" />}
      <Icon className={`text-lg ${isActive ? "text-primary-300" : ""}`} />
      <span className="flex-1">{label}</span>
      {countsUnreadTickets && unreadTickets > 0 && (
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary-500 px-1.5 text-[11px] font-bold text-white-A700">
          {unreadTickets}
        </span>
      )}
    </NavLink>
  );
}

function Sidebar({ unreadTickets, onNavigate, onPassword, onLogout, user }) {
  return (
    <div className="flex h-full flex-col bg-gray-900 text-gray-300">
      <div className="flex items-center gap-3 px-5 py-5">
        <Logo className="h-9 w-9" />
        <div className="min-w-0">
          <p className="font-poppins text-[15px] font-bold leading-tight text-white-A700">Platform Admin</p>
          <p className="text-xs text-gray-400">POS System</p>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{group.label}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavItem key={item.to} item={item} unreadTickets={unreadTickets} onNavigate={onNavigate} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white-A700/10 p-3">
        <div className="flex items-center gap-3 rounded-lg px-2 py-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-500/20 font-poppins text-sm font-bold text-primary-200">
            {(user?.displayName || "A").slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white-A700">{user?.displayName}</p>
            <p className="text-xs text-gray-500">Superadmin</p>
          </div>
        </div>
        <div className="mt-1 grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={onPassword}
            className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium text-gray-400 transition-colors hover:bg-white-A700/5 hover:text-white-A700"
          >
            <HiOutlineKey /> Password
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium text-gray-400 transition-colors hover:bg-danger-500/10 hover:text-danger-500"
          >
            <HiOutlineArrowRightOnRectangle /> Log out
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AdminNav() {
  const unreadTickets = useUnreadTickets();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  // Mounted on every /admin/* route, so <html>'s "dark" class stays synced from localStorage
  // whichever admin page is landed on first after login.
  const [theme, toggleTheme] = useTheme();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordForm, setPasswordForm] = useState(emptyPasswordForm);
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => setDrawerOpen(false), [location.pathname]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate("/admin/login", { replace: true });
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      toast.error("New password and confirmation don't match.");
      return;
    }
    setChangingPassword(true);
    try {
      await apiPatch("/api/admin/me/password", {
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      toast.success("Password changed.");
      setShowPasswordModal(false);
      setPasswordForm(emptyPasswordForm);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setChangingPassword(false);
    }
  };

  const sidebar = (
    <Sidebar
      user={user}
      unreadTickets={unreadTickets}
      onNavigate={() => setDrawerOpen(false)}
      onPassword={() => setShowPasswordModal(true)}
      onLogout={handleLogout}
    />
  );

  return (
    <>
      {/* Fixed on wide screens; a drawer under the md breakpoint. */}
      <aside className="fixed inset-y-0 left-0 z-30 w-64 md:hidden">{sidebar}</aside>
      {drawerOpen && (
        <div className="fixed inset-0 z-50 hidden md:block">
          <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-modal">
            {sidebar}
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-5 flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-white-A700/10 hover:text-white-A700"
            >
              <HiOutlineXMark className="text-lg" />
            </button>
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-20 pl-64 md:pl-0 border-b border-surface-border bg-white-A700/80 backdrop-blur dark:border-gray-700/80 dark:bg-gray-900/80">
        <div className="flex items-center gap-3 px-6 py-3 sm:px-4">
          <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Open menu" className={`${iconButton} hidden md:flex`}>
            <HiOutlineBars3 className="text-xl" />
          </button>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex w-full max-w-md items-center gap-2 rounded-lg border border-surface-border bg-surface-subtle px-3 py-2 text-left text-sm text-gray-500 transition-colors hover:border-primary-300 hover:bg-white-A700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:border-primary-500/50"
          >
            <HiOutlineMagnifyingGlass className="text-base" />
            <span className="flex-1 truncate">Search shops, users, tickets…</span>
            <kbd className="rounded border border-surface-border bg-white-A700 px-1.5 py-0.5 font-sans text-[11px] font-medium text-gray-500 sm:hidden dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300">
              {SHORTCUT_LABEL}
            </kbd>
          </button>
          <div className="ml-auto flex items-center gap-1">
            <PasswordResetRequestsBadge />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className={iconButton}
            >
              {theme === "dark" ? <HiOutlineSun className="text-lg" /> : <HiOutlineMoon className="text-lg" />}
            </button>
          </div>
        </div>
      </header>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      <Modal
        isOpen={showPasswordModal}
        onClose={() => {
          setShowPasswordModal(false);
          setPasswordForm(emptyPasswordForm);
        }}
        title="Change Password"
      >
        <form className="space-y-4" onSubmit={handleChangePassword}>
          <div>
            <label className={labelClass}>Current password</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={passwordForm.currentPassword}
              onChange={(e) => setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>New password</label>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))}
              className={inputClass}
              placeholder="At least 8 characters"
            />
          </div>
          <div>
            <label className={labelClass}>Confirm new password</label>
            <input
              type="password"
              required
              autoComplete="new-password"
              value={passwordForm.confirmPassword}
              onChange={(e) => setPasswordForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
              className={inputClass}
            />
          </div>
          <button
            type="submit"
            disabled={changingPassword}
            className="w-full rounded-lg bg-primary-600 py-2.5 text-sm font-medium text-white-A700 transition-colors hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {changingPassword ? "Changing…" : "Change Password"}
          </button>
        </form>
      </Modal>
    </>
  );
}
