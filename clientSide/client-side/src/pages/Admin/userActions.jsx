// Support actions on a shop user, shared by a shop's Users tab (ShopDetail.jsx) and the
// all-users page (Users.jsx), so both ask the same question and call the same endpoint.
import { HiOutlineClipboardDocument } from "react-icons/hi2";
import { useToast } from "components/Toast/ToastContext";
import { apiPatch, apiPost, API_BASE_URL } from "utils/api";
import { buttonClass } from "./shared";

// Asks first; resolves to null when the admin cancels.
export const toggleUserActive = (shopId, user) => {
  const verb = user.is_active ? "Deactivate" : "Reactivate";
  const ownerNote = user.is_active && user.role === "owner" ? " They won't be able to sign in or manage the shop." : "";
  if (!window.confirm(`${verb} ${user.display_name} (${user.username})?${ownerNote}`)) return null;
  return apiPatch(`/api/admin/shops/${shopId}/users/${user.id}/active`, { isActive: !user.is_active });
};

export const resetUserPassword = (shopId, user) => {
  if (!window.confirm(`Give ${user.display_name} a new temporary password? Their current one stops working.`)) return null;
  return apiPost(`/api/admin/shops/${shopId}/users/${user.id}/reset-password`);
};

// The temporary password a reset issued — shown once, with a copy button.
export function IssuedPasswordNotice({ issued }) {
  const toast = useToast();
  if (!issued) return null;
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
      <p>
        Temporary password for <strong>{issued.username}</strong> — shown only now. They'll be asked to choose a new one
        when they sign in.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <code className="rounded bg-white-A700 px-3 py-1.5 font-mono text-base tracking-wider text-gray-900 dark:bg-gray-900 dark:text-gray-100">
          {issued.tempPassword}
        </code>
        <button
          type="button"
          onClick={() => navigator.clipboard?.writeText(issued.tempPassword).then(() => toast.success("Copied."))}
          className={`${buttonClass.secondary} flex items-center gap-1`}
        >
          <HiOutlineClipboardDocument /> Copy
        </button>
      </div>
    </div>
  );
}

// A file the server streams (an export, the full backup). A plain link, so the browser saves it
// as it arrives with the session cookie, instead of the page holding the whole file in memory.
export const downloadHref = (path) => `${API_BASE_URL}${path}`;
