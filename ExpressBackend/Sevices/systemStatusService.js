const fs = require("fs");
const os = require("os");
const path = require("path");
const tls = require("tls");
const { execFile } = require("child_process");
const { promisify } = require("util");

// What the admin console's Health page knows about the server itself, beyond its requests:
// which commit it runs and how far that is behind the latest release, the machine's disk,
// memory and load, and when the site's HTTPS certificate runs out. All of it is read-only
// and cached, and every piece degrades to null (with the reason) instead of failing the page.

const run = promisify(execFile);
const REPO_ROOT = path.resolve(__dirname, "../..");
const GITHUB_CACHE_MS = 15 * 60 * 1000;
const GITHUB_RETRY_MS = 5 * 60 * 1000;
const SSL_CACHE_MS = 6 * 60 * 60 * 1000;

// Cached for a period, with a shorter one after a failure; concurrent callers share one fetch.
const cached = (load, { okMs, failMs = okMs }) => {
  const entries = new Map();
  return (key = "") => {
    const hit = entries.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = load(key).then(
      (result) => {
        entries.set(key, { value, until: Date.now() + (result?.error ? failMs : okMs) });
        return result;
      },
      (err) => {
        entries.set(key, { value, until: Date.now() + failMs });
        return { error: err.message };
      }
    );
    entries.set(key, { value, until: Infinity });
    return value;
  };
};

const git = async (...args) => (await run("git", args, { cwd: REPO_ROOT, timeout: 5000 })).stdout.trim();

// deploy/update-server.sh fetches one ref (a tag such as v1.0.6, or main) and resets to it;
// .git/FETCH_HEAD still names it, which is how the page can say "v1.0.6" instead of a hash.
const deployedRef = () => {
  try {
    const line = fs.readFileSync(path.join(REPO_ROOT, ".git", "FETCH_HEAD"), "utf8").split("\n")[0];
    const match = line.match(/\t(?:not-for-merge\t)?(?:tag|branch) '([^']+)'/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
};

const repoSlug = async () => {
  if (process.env.GITHUB_REPO) return process.env.GITHUB_REPO;
  const url = await git("config", "--get", "remote.origin.url");
  const match = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
  return match ? match[1] : null;
};

// Read once: the code on disk can't change under a running process without a restart.
let deployedPromise;
const getDeployedVersion = () => {
  deployedPromise ||= (async () => {
    try {
      const [commit, committedAt, subject] = (await git("log", "-1", "--format=%H%x1f%cI%x1f%s")).split("\x1f");
      return { commit, shortCommit: commit.slice(0, 7), committedAt, subject, ref: deployedRef(), repo: await repoSlug().catch(() => null) };
    } catch (err) {
      return { error: `Couldn't read the deployed commit: ${err.message}` };
    }
  })();
  return deployedPromise;
};

const github = async (slug, apiPath) => {
  const res = await fetch(`https://api.github.com/repos/${slug}${apiPath}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "pos-admin-health" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${apiPath}`);
  return res.json();
};

// The newest release (what phones update to) and how many commits the running server is behind
// it and behind main. GitHub's compare counts the commits `head` has that `base` lacks.
const loadReleaseStatus = async (key) => {
  const [slug, commit] = key.split("@");
  const release = await github(slug, "/releases/latest");
  const behind = async (head) => {
    if (!commit) return null;
    const diff = await github(slug, `/compare/${commit}...${encodeURIComponent(head)}`);
    return { status: diff.status, commits: diff.ahead_by, aheadBy: diff.behind_by };
  };
  const [behindRelease, behindMain] = await Promise.all([behind(release.tag_name), behind("main")]);
  return {
    tag: release.tag_name,
    version: release.tag_name.replace(/^v/, ""),
    publishedAt: release.published_at,
    url: release.html_url,
    apk: release.assets?.find((a) => a.name.endsWith(".apk"))?.browser_download_url || null,
    behindRelease,
    behindMain,
  };
};
const releaseStatusFor = cached(loadReleaseStatus, { okMs: GITHUB_CACHE_MS, failMs: GITHUB_RETRY_MS });

const getVersionStatus = async () => {
  const deployed = await getDeployedVersion();
  const slug = deployed.repo || (await repoSlug().catch(() => null));
  const latest = slug ? await releaseStatusFor(`${slug}@${deployed.commit || ""}`) : { error: "No GitHub repository is known (set GITHUB_REPO)" };
  return { deployed, latest };
};

// "1.0.10" vs "1.0.9" — numeric per part; anything unparsable sorts first.
const compareVersions = (a, b) => {
  const pa = String(a || "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
};

// Linux's MemFree leaves out the page cache the kernel gives back on demand; MemAvailable is
// what a new process could actually get. Elsewhere (a developer's laptop) os.freemem() it is.
const availableMemory = () => {
  try {
    const kb = fs.readFileSync("/proc/meminfo", "utf8").match(/^MemAvailable:\s+(\d+) kB/m);
    if (kb) return Number(kb[1]) * 1024;
  } catch {
    // not Linux
  }
  return os.freemem();
};

const getMachineStats = async () => {
  const totalMem = os.totalmem();
  const availMem = availableMemory();
  let disk = null;
  try {
    const s = await fs.promises.statfs(REPO_ROOT);
    disk = { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
    disk.usedPercent = Math.round(((disk.totalBytes - disk.freeBytes) / disk.totalBytes) * 1000) / 10;
  } catch (err) {
    disk = { error: err.message };
  }
  const cpus = os.cpus().length || 1;
  const [load1, load5, load15] = os.loadavg();
  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    uptimeSeconds: Math.round(os.uptime()),
    cpus,
    load: { load1, load5, load15, perCpu: Math.round((load1 / cpus) * 100) / 100 },
    memory: { totalBytes: totalMem, availableBytes: availMem, usedPercent: Math.round(((totalMem - availMem) / totalMem) * 1000) / 10 },
    disk,
  };
};

// The certificate the site actually serves, read the way a browser would. Skipped for local
// addresses, where there's no public certificate to check.
const loadCertificate = (host) =>
  new Promise((resolve) => {
    const socket = tls.connect({ host, port: 443, servername: host, timeout: 5000, rejectUnauthorized: false }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      if (!cert?.valid_to) return resolve({ host, error: "No certificate was served" });
      const validTo = new Date(cert.valid_to);
      resolve({
        host,
        issuer: cert.issuer?.O || cert.issuer?.CN || null,
        validTo,
        daysLeft: Math.floor((validTo - Date.now()) / 86400000),
        trusted: socket.authorized,
        trustError: socket.authorized ? null : String(socket.authorizationError || ""),
      });
    });
    socket.on("timeout", () => {
      socket.destroy();
      resolve({ host, error: "Timed out connecting on port 443" });
    });
    socket.on("error", (err) => resolve({ host, error: err.message }));
  });
const certificateFor = cached(loadCertificate, { okMs: SSL_CACHE_MS, failMs: GITHUB_RETRY_MS });

const isPublicHost = (host) => !!host && host !== "localhost" && !/^[\d.]+$|:/.test(host) && !host.endsWith(".localhost");

const getCertificateStatus = (host) => {
  const name = process.env.PUBLIC_HOST || host;
  return isPublicHost(name) ? certificateFor(name) : Promise.resolve(null);
};

module.exports = { getVersionStatus, getDeployedVersion, getMachineStats, getCertificateStatus, compareVersions };
