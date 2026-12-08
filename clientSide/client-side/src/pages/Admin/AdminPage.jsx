import { Helmet } from "react-helmet";
import AdminNav from "./AdminNav";

// The frame every admin page sits in: tab title, the console's side menu and top bar
// (AdminNav.jsx), and the page's own heading row (title, one-line description, actions on the
// right) when it has one.
export default function AdminPage({ title, heading, subtitle, actions, maxWidth = "max-w-7xl", children }) {
  return (
    <div className="min-h-screen bg-surface-subtle safe-pt safe-pb dark:bg-gray-900">
      <Helmet>
        <title>{title ? `${title} · Platform Admin` : "Platform Admin · POS System"}</title>
      </Helmet>
      <AdminNav />
      <div className="pl-64 md:pl-0">
        <main className={`mx-auto ${maxWidth} px-8 py-8 md:px-6 sm:px-4 sm:py-5`}>
          {heading && (
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="font-poppins text-2xl font-bold tracking-tight text-gray-900 dark:text-gray-50">{heading}</h1>
                {subtitle && <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{subtitle}</p>}
              </div>
              {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
