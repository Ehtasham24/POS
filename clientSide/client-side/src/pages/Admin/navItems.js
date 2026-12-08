import {
  HiOutlineBuildingStorefront,
  HiOutlineChartBar,
  HiOutlineCalculator,
  HiOutlineSquares2X2,
  HiOutlineHeart,
  HiOutlineClipboardDocumentList,
  HiOutlineMegaphone,
  HiOutlineLifebuoy,
  HiOutlineUsers,
} from "react-icons/hi2";

// Grouped as the admin thinks of them: watching the platform, running it, and tools.
// Also the page list Ctrl+K searches (CommandPalette.jsx).
export const NAV_GROUPS = [
  {
    label: "Monitor",
    items: [
      { to: "/admin", label: "Overview", icon: HiOutlineSquares2X2, end: true },
      { to: "/admin/health", label: "Health", icon: HiOutlineHeart },
      { to: "/admin/usage", label: "Usage", icon: HiOutlineChartBar },
      { to: "/admin/activity", label: "Activity", icon: HiOutlineClipboardDocumentList },
    ],
  },
  {
    label: "Manage",
    items: [
      { to: "/admin/shops", label: "Shops", icon: HiOutlineBuildingStorefront },
      { to: "/admin/users", label: "Users", icon: HiOutlineUsers },
      { to: "/admin/tickets", label: "Tickets", icon: HiOutlineLifebuoy, countsUnreadTickets: true },
      { to: "/admin/announcements", label: "Announcements", icon: HiOutlineMegaphone },
    ],
  },
  { label: "Tools", items: [{ to: "/admin/estimator", label: "Estimator", icon: HiOutlineCalculator }] },
];

