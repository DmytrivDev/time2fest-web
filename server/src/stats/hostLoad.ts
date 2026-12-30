/**
 * Load of the machine the process runs on, percent: a container reads the host's `/proc`, so test and production on one node
 * show the same number. CPU is the share of busy time since the previous read; outside Linux (a laptop) it comes from `os`.
 */
import { readFile, statfs } from 'node:fs/promises';
import { cpus, freemem, totalmem } from 'node:os';

export interface HostLoad {
  /** `null` on the first read: nothing to compare with yet. */
  cpu: number | null;
  memory: number;
  disk: number;
}
interface CpuTimes {
  busy: number;
  total: number;
}

/** The `cpu` line of `/proc/stat`: user nice system idle iowait irq softirq steal (guest time is already in user). */
export function cpuTimesOf(stat: string): CpuTimes | null {
  const n = /^cpu\s+(.+)$/m.exec(stat)?.[1]?.trim().split(/\s+/).slice(0, 8).map(Number);
  if (!n || n.length < 4 || n.some((x) => !Number.isFinite(x))) return null;
  const total = n.reduce((a, b) => a + b, 0);
  return { busy: total - n[3]! - (n[4] ?? 0), total };
}

export function memoryUsedOf(meminfo: string): number | null {
  const kb = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(meminfo)?.[1]);
  const total = kb('MemTotal');
  const free = kb('MemAvailable');
  return total > 0 && Number.isFinite(free) ? (1 - free / total) * 100 : null;
}

const osTimes = (): CpuTimes => {
  let busy = 0;
  let total = 0;
  for (const { times } of cpus()) {
    const all = times.user + times.nice + times.sys + times.idle + times.irq;
    total += all;
    busy += all - times.idle;
  }
  return { busy, total };
};

const round = (x: number): number => Math.round(Math.min(100, Math.max(0, x)) * 10) / 10;

export function createHostLoad(read: (path: string) => Promise<string> = (p) => readFile(p, 'utf8')): () => Promise<HostLoad> {
  let before: CpuTimes | null = null;
  return async () => {
    const [stat, meminfo, fs] = await Promise.all([read('/proc/stat').catch(() => ''), read('/proc/meminfo').catch(() => ''), statfs('/')]);
    const now = cpuTimesOf(stat) ?? osTimes();
    const cpu = before && now.total > before.total ? round(((now.busy - before.busy) / (now.total - before.total)) * 100) : null;
    before = now;
    const used = fs.blocks - fs.bfree;
    return { cpu, memory: round(memoryUsedOf(meminfo) ?? (1 - freemem() / totalmem()) * 100), disk: round((used / (used + fs.bavail)) * 100) };
  };
}
