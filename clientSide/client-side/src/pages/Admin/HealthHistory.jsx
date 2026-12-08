import { useEffect, useState } from "react";
import { HiOutlineClock } from "react-icons/hi2";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import { SkeletonRows } from "components";
import { apiGet } from "utils/api";
import { Card, Chip, formatDateTime, timeAgo, thClass, tdClass } from "./shared";

// The Health page's history past a restart (/api/admin/health/history, migration 038): requests,
// errors, response times and the machine's load over the last day, week or month, with the
// server's restarts and its most frequent errors.

const RANGES = [
  ["24h", "24 hours"],
  ["7d", "7 days"],
  ["30d", "30 days"],
];
const GRID_COLOR = "#9ca3af33";
const axis = { stroke: "#9ca3af", fontSize: 12, tickLine: false };
const legendText = (value) => <span className="text-gray-600 dark:text-gray-300">{value}</span>;

const pointLabel = (range) => (value) =>
  new Date(value).toLocaleString(undefined, range === "24h" ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric", hour: range === "7d" ? "2-digit" : undefined });

const HistoryTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg bg-gray-800 px-3 py-2 text-xs text-white-A700 shadow-lg">
      <p className="mb-1 font-semibold">{formatDateTime(label)}</p>
      {payload.map((item) => (
        <p key={item.dataKey}>
          {item.name}: <span className="font-semibold">{item.value == null ? "—" : item.value}</span>
        </p>
      ))}
    </div>
  );
};

function RangeTabs({ value, onChange }) {
  return (
    <div className="flex rounded-lg bg-surface-muted p-0.5 dark:bg-gray-700/60">
      {RANGES.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
            value === key
              ? "bg-white-A700 text-gray-900 shadow-sm dark:bg-gray-800 dark:text-gray-100"
              : "text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-100"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Figure({ label, value, tone }) {
  return (
    <div className="rounded-xl bg-surface-subtle px-4 py-3 dark:bg-gray-900/40">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
      <p className={`mt-0.5 font-poppins text-xl font-bold ${tone || "text-gray-800 dark:text-gray-100"}`}>{value}</p>
    </div>
  );
}

export default function HealthHistory() {
  const [range, setRange] = useState("24h");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    apiGet(`/api/admin/health/history?range=${range}`)
      .then((result) => alive && setData(result))
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [range]);

  const label = pointLabel(range);
  const series = data?.series?.map((p) => ({ ...p, succeeded: p.requests - p.server_errors }));

  return (
    <Card
      title="History"
      subtitle="Saved every minute, kept 30 days — survives restarts"
      actions={<RangeTabs value={range} onChange={setRange} />}
    >
      {error ? (
        <p className="px-5 py-6 text-sm text-danger-600">{error}</p>
      ) : !data ? (
        <SkeletonRows count={4} />
      ) : !data.available ? (
        <p className="flex items-center gap-2 px-5 py-6 text-sm text-amber-700 dark:text-amber-400">
          <HiOutlineClock className="text-lg" /> {data.reason}
        </p>
      ) : (
        <div className="space-y-6 p-5">
          <div className="grid grid-cols-4 gap-3 md:grid-cols-2">
            <Figure
              label="Uptime"
              value={data.totals.uptimePercent == null ? "—" : `${data.totals.uptimePercent}%`}
              tone={data.totals.uptimePercent != null && data.totals.uptimePercent < 99 ? "text-amber-600 dark:text-amber-400" : undefined}
            />
            <Figure label="Requests" value={data.totals.requests.toLocaleString()} />
            <Figure
              label="Server errors"
              value={`${data.totals.serverErrors.toLocaleString()} (${data.totals.errorRatePercent}%)`}
              tone={data.totals.serverErrors ? "text-danger-600" : undefined}
            />
            <Figure label="Restarts" value={data.starts.length} />
          </div>

          {series.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Nothing recorded in this range yet.</p>
          ) : (
            <div className="grid grid-cols-2 gap-6 md:grid-cols-1">
              <div>
                <p className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-200">Requests (per {data.bucket})</p>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={series} margin={{ top: 4, left: 0, right: 8 }}>
                    <CartesianGrid stroke={GRID_COLOR} vertical={false} />
                    <XAxis dataKey="at" tickFormatter={label} minTickGap={24} {...axis} />
                    <YAxis {...axis} axisLine={false} width={44} allowDecimals={false} />
                    <Tooltip content={<HistoryTooltip />} cursor={{ fill: GRID_COLOR }} />
                    <Legend formatter={legendText} iconSize={10} />
                    <Bar dataKey="succeeded" name="OK" stackId="r" fill="#4f46e5" isAnimationActive={false} />
                    <Bar dataKey="server_errors" name="Errors" stackId="r" fill="#dc2626" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div>
                <p className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-200">Slowest responses and machine</p>
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={series} margin={{ top: 4, left: 0, right: 8 }}>
                    <CartesianGrid stroke={GRID_COLOR} vertical={false} />
                    <XAxis dataKey="at" tickFormatter={label} minTickGap={24} {...axis} />
                    <YAxis yAxisId="ms" {...axis} axisLine={false} width={44} />
                    <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} {...axis} axisLine={false} width={36} />
                    <Tooltip content={<HistoryTooltip />} />
                    <Legend formatter={legendText} iconSize={10} />
                    <Line yAxisId="ms" dataKey="p95" name="p95 ms" stroke="#d97706" dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
                    <Line yAxisId="pct" dataKey="memory_percent" name="Memory %" stroke="#0891b2" dot={false} strokeWidth={1.5} isAnimationActive={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-6 md:grid-cols-1">
            <div>
              <p className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-200">Server starts</p>
              {data.starts.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">No restarts in this range.</p>
              ) : (
                <ul className="divide-y divide-surface-border rounded-xl border border-surface-border text-sm dark:divide-gray-700 dark:border-gray-700">
                  {data.starts.map((s) => (
                    <li key={s.at} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span title={formatDateTime(s.at)} className="text-gray-700 dark:text-gray-200">
                        {timeAgo(s.at)}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {s.details?.ref && <Chip tone="primary">{s.details.ref}</Chip>}
                        {s.details?.commit && <code className="text-xs text-gray-500">{s.details.commit}</code>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-200">Most frequent errors</p>
              {data.topErrors.length === 0 ? (
                <p className="text-sm text-success-600 dark:text-success-500">No server errors in this range.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-surface-border dark:border-gray-700">
                  <table className="w-full table-auto">
                    <thead>
                      <tr>
                        <th className={thClass}>Error</th>
                        <th className={`${thClass} text-right`}>Times</th>
                        <th className={thClass}>Last</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border dark:divide-gray-700">
                      {data.topErrors.map((e) => (
                        <tr key={`${e.method} ${e.path} ${e.message}`}>
                          <td className={`${tdClass} max-w-xs`}>
                            <p className="truncate font-medium" title={e.message}>
                              {e.message}
                            </p>
                            <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                              {e.method} {e.path}
                            </p>
                          </td>
                          <td className={`${tdClass} text-right font-semibold`}>{e.count}</td>
                          <td className={`${tdClass} whitespace-nowrap`}>{timeAgo(e.last_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
