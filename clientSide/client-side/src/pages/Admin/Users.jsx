import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { HiOutlineMagnifyingGlass, HiOutlineUsers, HiOutlineCheckBadge, HiOutlineBolt, HiOutlineKey } from "react-icons/hi2";
import { SkeletonRows } from "components";
import Pagination from "components/Pagination";
import { useToast } from "components/Toast/ToastContext";
import { apiGet } from "utils/api";
import useUrlFilterState from "hooks/useUrlFilterState";
import AdminPage from "./AdminPage";
import { cardClass, inputClass, thClass, tdClass, buttonClass, timeAgo, formatDateTime, StatTile, Chip } from "./shared";
import { toggleUserActive, resetUserPassword, IssuedPasswordNotice } from "./userActions";

// Every shop's users in one list (Sevices/adminDirectoryService.js's listAllUsers): find
// someone by name, username, phone or CNIC without knowing their shop, and reset their
// password or switch them off from here. The filters live in the URL, so Ctrl+K can link to a
// search and Back returns to it.
const SEARCH_DELAY_MS = 300;

export default function AdminUsers() {
  const toast = useToast();
  const [search, setSearch] = useUrlFilterState("search", "");
  const [role, setRole] = useUrlFilterState("role", "");
  const [status, setStatus] = useUrlFilterState("status", "");
  const [sort, setSort] = useUrlFilterState("sort", "recent");
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState(search);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [issued, setIssued] = useState(null);

  // Typing updates the URL (and the list) once the admin pauses.
  useEffect(() => setTyped(search), [search]);
  useEffect(() => {
    if (typed === search) return undefined;
    const timer = setTimeout(() => setSearch(typed), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed, search, setSearch]);
  useEffect(() => setPage(1), [search, role, status, sort]);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, pageSize: 25, sort });
      if (search) params.set("search", search);
      if (role) params.set("role", role);
      if (status) params.set("status", status);
      setData(await apiGet(`/api/admin/users?${params}`));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, role, status, sort, page]);

  const run = async (key, request, success) => {
    if (!request) return null;
    setBusy(key);
    try {
      const result = await request;
      if (success) toast.success(success);
      await load();
      return result;
    } catch (err) {
      toast.error(err.message);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const toggle = (u) =>
    run(`user-${u.id}`, toggleUserActive(u.shop_id, u), `${u.display_name} ${u.is_active ? "deactivated" : "reactivated"}.`);

  const reset = async (u) => {
    const result = await run(`reset-${u.id}`, resetUserPassword(u.shop_id, u));
    if (result) setIssued(result);
  };

  const totals = data?.totals;

  return (
    <AdminPage title="Users" heading="Users" subtitle="Everyone who signs in to a shop, across all shops.">
      <div className="space-y-6">
        <div className="grid grid-cols-4 gap-4 md:grid-cols-2 sm:grid-cols-1">
          <StatTile label="Users" value={totals ? totals.total.toLocaleString() : "—"} note={totals && `${totals.owners} owners`} icon={HiOutlineUsers} />
          <StatTile
            label="Active accounts"
            value={totals ? totals.active.toLocaleString() : "—"}
            note={totals && `${totals.total - totals.active} deactivated`}
            icon={HiOutlineCheckBadge}
            tone="success"
          />
          <StatTile
            label="Used the app this week"
            value={totals ? totals.active_this_week.toLocaleString() : "—"}
            note="Did something in the last 7 days"
            icon={HiOutlineBolt}
            tone="amber"
          />
          <StatTile
            label="Must change password"
            value={totals ? totals.must_change_password.toLocaleString() : "—"}
            note="On a temporary password"
            icon={HiOutlineKey}
            tone="gray"
          />
        </div>

        <IssuedPasswordNotice issued={issued} />

        <div className={cardClass}>
          <div className="flex flex-wrap items-center gap-3 border-b border-surface-border p-4 dark:border-gray-700/80">
            <div className="relative min-w-[16rem] flex-1">
              <HiOutlineMagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 mt-0.5 -translate-y-1/2 text-gray-400" />
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="Name, username, phone, CNIC, email or shop"
                className={`${inputClass} pl-9`}
              />
            </div>
            <select value={role} onChange={(e) => setRole(e.target.value)} className={`${inputClass} w-auto`}>
              <option value="">All roles</option>
              <option value="owner">Owners</option>
              <option value="cashier">Cashiers</option>
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputClass} w-auto`}>
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="inactive">Deactivated</option>
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className={`${inputClass} w-auto`}>
              <option value="recent">Recently active</option>
              <option value="name">Name</option>
              <option value="newest">Newest</option>
            </select>
          </div>

          {!data ? (
            <SkeletonRows count={8} />
          ) : data.rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-gray-500 dark:text-gray-400">No users match these filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className={`w-full min-w-[56rem] table-auto ${loading ? "opacity-60" : ""}`}>
                <thead className="bg-surface-subtle dark:bg-gray-900/40">
                  <tr>
                    <th className={thClass}>User</th>
                    <th className={thClass}>Shop</th>
                    <th className={thClass}>Contact</th>
                    <th className={thClass}>Last active</th>
                    <th className={thClass}>Status</th>
                    <th className={thClass} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border dark:divide-gray-700">
                  {data.rows.map((u) => (
                    <tr key={u.id} className={`transition-colors hover:bg-surface-subtle dark:hover:bg-gray-700/30 ${u.is_active ? "" : "opacity-60"}`}>
                      <td className={tdClass}>
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-bold text-primary-700 dark:bg-primary-500/20 dark:text-primary-300">
                            {(u.display_name || u.username).slice(0, 1).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="font-medium text-gray-800 dark:text-gray-100">{u.display_name}</p>
                            <p className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                              @{u.username}
                              <Chip tone={u.role === "owner" ? "primary" : "gray"} className="capitalize">
                                {u.role}
                              </Chip>
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className={tdClass}>
                        <Link to={`/admin/shops?shop=${u.shop_id}`} className="font-medium hover:text-primary-600 hover:underline">
                          {u.shop_name}
                        </Link>
                        {!u.shop_is_active && <p className="text-xs text-danger-600 dark:text-danger-500">Shop deactivated</p>}
                      </td>
                      <td className={`${tdClass} text-xs`}>
                        {u.phone && <p>{u.phone}</p>}
                        {u.cnic && <p className="text-gray-500 dark:text-gray-400">CNIC {u.cnic}</p>}
                        {u.email && <p className="text-gray-500 dark:text-gray-400">{u.email}</p>}
                        {!u.phone && !u.cnic && !u.email && <span className="text-gray-400">—</span>}
                      </td>
                      <td className={tdClass} title={`Last sign-in: ${formatDateTime(u.last_login_at)}`}>
                        {timeAgo(u.last_active_at)}
                        {u.last_active_device && <p className="text-xs text-gray-500 dark:text-gray-400">on {u.last_active_device}</p>}
                      </td>
                      <td className={tdClass}>
                        <Chip tone={u.is_active ? "success" : "gray"}>{u.is_active ? "Active" : "Deactivated"}</Chip>
                        {u.must_change_password && <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">Temporary password</p>}
                      </td>
                      <td className={`${tdClass} whitespace-nowrap text-right`}>
                        <button
                          type="button"
                          disabled={busy === `reset-${u.id}` || !u.is_active}
                          onClick={() => reset(u)}
                          className={`${buttonClass.secondary} mr-2`}
                        >
                          Reset password
                        </button>
                        <button
                          type="button"
                          disabled={busy === `user-${u.id}`}
                          onClick={() => toggle(u)}
                          className={u.is_active ? buttonClass.danger : buttonClass.secondary}
                        >
                          {u.is_active ? "Deactivate" : "Reactivate"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data && data.totalCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-border px-4 py-3 text-sm text-gray-500 dark:border-gray-700/80 dark:text-gray-400">
              <span>
                {data.totalCount.toLocaleString()} user{data.totalCount === 1 ? "" : "s"}
              </span>
              <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} loading={loading} />
            </div>
          )}
        </div>
      </div>
    </AdminPage>
  );
}
