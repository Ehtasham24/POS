import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  HiOutlineMagnifyingGlass,
  HiOutlineBuildingStorefront,
  HiOutlineUser,
  HiOutlineLifebuoy,
  HiOutlineArrowUturnLeft,
} from "react-icons/hi2";
import { apiGet } from "utils/api";
import { NAV_GROUPS } from "./navItems";

// Ctrl+K (⌘K): jump to any page, shop, user or ticket by typing. Pages are matched here; shops,
// users and tickets come from /api/admin/search (adminDirectoryService.js), a moment after
// typing stops. ↑/↓ move, Enter opens, Esc closes.
const SEARCH_DELAY_MS = 200;
const PAGES = NAV_GROUPS.flatMap((g) => g.items);

const resultsToItems = (query, found) => {
  const q = query.trim().toLowerCase();
  const pages = PAGES.filter((p) => !q || p.label.toLowerCase().includes(q)).map((p) => ({
    key: `page-${p.to}`,
    group: "Pages",
    icon: p.icon,
    title: p.label,
    to: p.to,
  }));
  if (!found) return pages;
  return [
    ...pages,
    ...found.shops.map((s) => ({
      key: `shop-${s.id}`,
      group: "Shops",
      icon: HiOutlineBuildingStorefront,
      title: s.name,
      hint: `#${s.id} · ${s.tier}${s.is_active ? "" : " · inactive"}`,
      to: `/admin/shops?shop=${s.id}`,
    })),
    ...found.users.map((u) => ({
      key: `user-${u.id}`,
      group: "Users",
      icon: HiOutlineUser,
      title: `${u.display_name} (${u.username})`,
      hint: `${u.shop_name} · ${u.role}${u.is_active ? "" : " · deactivated"}`,
      to: `/admin/users?search=${encodeURIComponent(u.username)}`,
    })),
    ...found.tickets.map((t) => ({
      key: `ticket-${t.id}`,
      group: "Tickets",
      icon: HiOutlineLifebuoy,
      title: `#${t.id} ${t.title}`,
      hint: `${t.shop_name} · ${t.status.replace(/_/g, " ")}`,
      to: `/admin/tickets/${t.id}`,
    })),
  ];
};

export default function CommandPalette({ open, onClose }) {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setFound(null);
    setActive(0);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const term = query.trim();
    if (term.length < 2) {
      setFound(null);
      setLoading(false);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    const timer = setTimeout(() => {
      apiGet(`/api/admin/search?q=${encodeURIComponent(term)}`)
        .then((data) => alive && setFound(data))
        .catch(() => alive && setFound({ shops: [], users: [], tickets: [] }))
        .finally(() => alive && setLoading(false));
    }, SEARCH_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, open]);

  const items = useMemo(() => resultsToItems(query, found), [query, found]);
  useEffect(() => setActive(0), [items.length]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  const choose = (item) => {
    if (!item) return;
    onClose();
    navigate(item.to);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(items[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  let lastGroup = null;
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-surface-border bg-white-A700 shadow-modal dark:border-gray-700 dark:bg-gray-800">
        <div className="flex items-center gap-3 border-b border-surface-border px-4 dark:border-gray-700">
          <HiOutlineMagnifyingGlass className="text-lg text-gray-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search shops, users (name, phone, CNIC), tickets or pages…"
            className="w-full border-0 bg-transparent py-4 text-sm text-gray-900 placeholder-gray-400 focus:ring-0 dark:text-gray-100"
          />
          {loading && <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />}
        </div>
        <ul ref={listRef} className="max-h-[60vh] overflow-y-auto p-2">
          {items.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
              {loading ? "Searching…" : `Nothing matches "${query.trim()}".`}
            </li>
          )}
          {items.map((item, index) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            const Icon = item.icon;
            const isActive = index === active;
            return (
              <li key={item.key}>
                {header && (
                  <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400 first:pt-1">{header}</p>
                )}
                <button
                  type="button"
                  data-index={index}
                  onMouseMove={() => setActive(index)}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
                    isActive ? "bg-primary-50 text-primary-700 dark:bg-primary-500/20 dark:text-primary-300" : "text-gray-700 dark:text-gray-200"
                  }`}
                >
                  <Icon className="shrink-0 text-base opacity-70" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.title}</span>
                    {item.hint && <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{item.hint}</span>}
                  </span>
                  {isActive && <HiOutlineArrowUturnLeft className="shrink-0 text-sm opacity-60" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-surface-border px-4 py-2 text-[11px] text-gray-500 dark:border-gray-700 dark:text-gray-400">
          <span>↑ ↓ to move</span>
          <span>Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
