import {
  HiOutlineRocketLaunch,
  HiOutlineCpuChip,
  HiOutlineShieldCheck,
  HiOutlineCircleStack,
  HiOutlineArrowDownTray,
  HiOutlineArrowTopRightOnSquare,
} from "react-icons/hi2";
import { Card, Chip, buttonClass, formatBytes, formatDateTime, timeAgo, quotaBarColorClass } from "./shared";
import { downloadHref } from "./userActions";

// The Health page's "is the server itself in shape" half (/api/admin/health/system, from
// Sevices/adminService.js's getSystemStatus): what's deployed against the latest release, the
// registers' app versions, the machine's disk/memory/load, the HTTPS certificate, and backups.

const DISK_WARN_PERCENT = 85;
const MEMORY_WARN_PERCENT = 90;
const LOAD_WARN_PER_CPU = 1.5;
const CERT_WARN_DAYS = 14;
const BACKUP_WARN_DAYS = 7;
const DAY_MS = 86400000;

const daysSince = (value) => (value ? Math.floor((Date.now() - new Date(value)) / DAY_MS) : null);

// What needs doing, for the banner at the top of the page. Each is a warning, not an outage.
export const warningsOf = (s) => {
  if (!s) return [];
  const warnings = [];
  const behind = s.version.latest?.behindRelease?.commits;
  if (behind > 0) warnings.push(`The server is ${behind} commit(s) behind release ${s.version.latest.tag} — deploy it (deploy/update-server.sh).`);
  const oldRegisters = s.registers.filter((r) => r.behind).reduce((n, r) => n + r.registers, 0);
  if (oldRegisters) warnings.push(`${oldRegisters} Android register(s) on an older app than ${s.version.latest.tag}.`);
  const { disk, memory, load } = s.machine;
  if (disk?.usedPercent >= DISK_WARN_PERCENT) warnings.push(`Server disk is ${disk.usedPercent}% full (${formatBytes(disk.freeBytes)} left).`);
  if (memory.usedPercent >= MEMORY_WARN_PERCENT) warnings.push(`Server memory is ${memory.usedPercent}% used.`);
  if (load.perCpu >= LOAD_WARN_PER_CPU) warnings.push(`Server is overloaded: load ${load.load1.toFixed(2)} on ${s.machine.cpus} CPU(s).`);
  const cert = s.certificate;
  if (cert?.error) warnings.push(`Couldn't check the HTTPS certificate for ${cert.host}: ${cert.error}`);
  else if (cert && cert.daysLeft < CERT_WARN_DAYS) warnings.push(`HTTPS certificate for ${cert.host} expires in ${cert.daysLeft} day(s) — check certbot's renewal.`);
  else if (cert && !cert.trusted) warnings.push(`Browsers don't trust the HTTPS certificate for ${cert.host}: ${cert.trustError}`);
  const age = daysSince(s.backup.last?.at);
  if (age == null) warnings.push("No full backup has been downloaded yet — the database plan keeps none of its own.");
  else if (age >= BACKUP_WARN_DAYS) warnings.push(`The last full backup is ${age} days old.`);
  return warnings;
};

function Row({ label, children }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <dt className="text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="text-right font-medium text-gray-800 dark:text-gray-100">{children}</dd>
    </div>
  );
}

function Meter({ label, percent, detail }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="text-gray-500 dark:text-gray-400">{label}</span>
        <span className="font-semibold text-gray-800 dark:text-gray-100">{percent == null ? "—" : `${percent}%`}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-muted dark:bg-gray-700">
        <div className={`h-full rounded-full ${quotaBarColorClass(percent || 0)}`} style={{ width: `${Math.min(percent || 0, 100)}%` }} />
      </div>
      {detail && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{detail}</p>}
    </div>
  );
}

const CardIcon = ({ icon: Icon }) => <Icon className="text-lg text-gray-400" />;

function DeployCard({ version, registers }) {
  const { deployed, latest } = version;
  const known = latest && !latest.error;
  const behind = latest?.behindRelease?.commits;
  const unreleased = latest?.behindMain?.commits;
  return (
    <Card title="Deployment" subtitle="What the server runs, against the latest release" actions={<CardIcon icon={HiOutlineRocketLaunch} />}>
      <dl className="divide-y divide-surface-border px-5 py-2 dark:divide-gray-700/80">
        <Row label="Running">
          {deployed.error ? (
            <span className="text-danger-600">{deployed.error}</span>
          ) : (
            <>
              {deployed.ref && <Chip tone="primary" className="mr-1.5">{deployed.ref}</Chip>}
              <code className="text-xs">{deployed.shortCommit}</code>
              <p className="max-w-[16rem] truncate text-xs font-normal text-gray-500 dark:text-gray-400" title={deployed.subject}>
                {deployed.subject} · {timeAgo(deployed.committedAt)}
              </p>
            </>
          )}
        </Row>
        <Row label="Latest release">
          {!known ? (
            <span className="text-xs font-normal text-gray-500">{latest?.error || "Unknown"}</span>
          ) : (
            <>
              <a href={latest.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-primary-600 hover:underline">
                {latest.tag} <HiOutlineArrowTopRightOnSquare className="text-xs" />
              </a>
              <p className="text-xs font-normal text-gray-500 dark:text-gray-400">published {timeAgo(latest.publishedAt)}</p>
            </>
          )}
        </Row>
        {known && (
          <Row label="Status">
            {behind > 0 ? (
              <Chip tone="amber">{behind} commit(s) behind the release</Chip>
            ) : (
              <Chip tone="success">Up to date with {latest.tag}</Chip>
            )}
            {unreleased > 0 && (
              <p className="mt-1 text-xs font-normal text-gray-500 dark:text-gray-400">{unreleased} newer commit(s) on main, not released yet</p>
            )}
          </Row>
        )}
        <Row label="Registers">
          {registers.length === 0 ? (
            <span className="font-normal text-gray-500">None registered</span>
          ) : (
            <div className="flex flex-wrap justify-end gap-1.5">
              {registers.map((r) => (
                <Chip key={`${r.platform}-${r.version}`} tone={r.behind ? "amber" : r.behind === false ? "success" : "gray"}>
                  {r.platform} {r.version} × {r.registers}
                </Chip>
              ))}
            </div>
          )}
        </Row>
      </dl>
    </Card>
  );
}

function MachineCard({ machine }) {
  const { disk, memory, load } = machine;
  return (
    <Card title="Server machine" subtitle={`${machine.hostname} · up ${Math.floor(machine.uptimeSeconds / 86400)} day(s)`} actions={<CardIcon icon={HiOutlineCpuChip} />}>
      <div className="space-y-4 p-5">
        <Meter
          label="Disk"
          percent={disk?.usedPercent ?? null}
          detail={disk?.error ? disk.error : `${formatBytes(disk.freeBytes)} free of ${formatBytes(disk.totalBytes)}`}
        />
        <Meter
          label="Memory"
          percent={memory.usedPercent}
          detail={`${formatBytes(memory.availableBytes)} available of ${formatBytes(memory.totalBytes)}`}
        />
        <Meter
          label="CPU load"
          percent={Math.round((load.load1 / machine.cpus) * 100)}
          detail={`${load.load1.toFixed(2)} · ${load.load5.toFixed(2)} · ${load.load15.toFixed(2)} (1, 5, 15 min) on ${machine.cpus} CPU(s)`}
        />
      </div>
    </Card>
  );
}

function SafetyCard({ certificate, backup }) {
  const last = backup.last;
  const age = daysSince(last?.at);
  return (
    <Card title="Certificate and backup" actions={<CardIcon icon={HiOutlineShieldCheck} />}>
      <dl className="divide-y divide-surface-border px-5 py-2 dark:divide-gray-700/80">
        <Row label="HTTPS certificate">
          {!certificate ? (
            <span className="font-normal text-gray-500">Not checked on a local address</span>
          ) : certificate.error ? (
            <span className="text-xs text-danger-600">{certificate.error}</span>
          ) : (
            <>
              <Chip tone={certificate.daysLeft < CERT_WARN_DAYS ? "danger" : certificate.daysLeft < 30 ? "amber" : "success"}>
                {certificate.daysLeft} days left
              </Chip>
              <p className="text-xs font-normal text-gray-500 dark:text-gray-400">
                {certificate.issuer} · until {formatDateTime(certificate.validTo)}
              </p>
            </>
          )}
        </Row>
        <Row label="Last full backup">
          {last ? (
            <>
              <Chip tone={age >= BACKUP_WARN_DAYS ? "amber" : "success"}>{timeAgo(last.at)}</Chip>
              <p className="text-xs font-normal text-gray-500 dark:text-gray-400">
                {Number(last.rows).toLocaleString()} rows in {last.tables} tables
              </p>
            </>
          ) : (
            <Chip tone="danger">Never</Chip>
          )}
        </Row>
      </dl>
      <div className="flex items-start gap-3 border-t border-surface-border px-5 py-4 dark:border-gray-700/80">
        <HiOutlineCircleStack className="mt-0.5 shrink-0 text-lg text-gray-400" />
        <p className="flex-1 text-xs text-gray-500 dark:text-gray-400">
          Every table, as one .json.gz file. It includes password hashes — keep it somewhere private.
        </p>
        <a href={downloadHref("/api/admin/backup")} download className={`${buttonClass.secondary} flex shrink-0 items-center gap-1.5`}>
          <HiOutlineArrowDownTray /> Download
        </a>
      </div>
    </Card>
  );
}

export default function SystemCards({ system }) {
  return (
    <div className="grid grid-cols-3 gap-6 md:grid-cols-1">
      <DeployCard version={system.version} registers={system.registers} />
      <MachineCard machine={system.machine} />
      <SafetyCard certificate={system.certificate} backup={system.backup} />
    </div>
  );
}
