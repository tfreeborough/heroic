/**
 * Run a child process WITHOUT blocking Bun's event loop.
 *
 * Never Bun.spawnSync inside a Bun.serve handler for anything that can run
 * longer than a moment (rclone to Drive, an ffmpeg encode): the loop freezes,
 * the browser's connection idles out under it, and when the handler finally
 * returns Bun writes the reply to a dead socket — on 1.2.x that was a
 * segfault inside uWS (HttpResponse::writeMark), taking the whole Desk down.
 */
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type ExecResult = { ok: boolean; exitCode: number; out: string; err: string };

/**
 * A child's output goes to files, never through a pipe the Desk reads. On
 * Bun 1.2 a reader on a child's pipe can be closed by Bun itself while the
 * child is still writing (seen on Whisper and on ffmpeg's progress lines);
 * the next chunk then throws "Controller is already closed" from inside
 * Bun's own stream code, uncaught, which took the whole Desk down.
 */
const TMP = join(tmpdir(), `desk-exec-${process.pid}`);
mkdirSync(TMP, { recursive: true });
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }));
let count = 0;
const textOf = async (file: string): Promise<string> => {
  const f = Bun.file(file);
  return (await f.exists()) ? f.text() : "";
};

/** `signal` kills the child when it fires (e.g. the browser dropped the request). */
export const exec = async (cmd: string[], cwd?: string, signal?: AbortSignal): Promise<ExecResult> => {
  const stem = join(TMP, String(++count));
  const p = Bun.spawn(cmd, { cwd, stdin: "ignore", stdout: Bun.file(`${stem}.out`), stderr: Bun.file(`${stem}.err`) });
  const kill = () => p.kill("SIGKILL");
  if (signal?.aborted) kill();
  signal?.addEventListener("abort", kill, { once: true });
  try {
    const exitCode = await p.exited;
    const [out, err] = await Promise.all([textOf(`${stem}.out`), textOf(`${stem}.err`)]);
    return { ok: exitCode === 0, exitCode, out, err };
  } finally {
    signal?.removeEventListener("abort", kill);
    rmSync(`${stem}.out`, { force: true });
    rmSync(`${stem}.err`, { force: true });
  }
};

/**
 * Run a long command whose stdout is progress lines, calling `onLine` with
 * the newest ones as it goes: the `log` file it writes to is read every
 * half second (see above for why it's a file).
 */
export const watched = async (cmd: string[], log: string, onLine: (line: string) => void): Promise<{ code: number; err: string }> => {
  const errFile = `${log}.err`;
  const p = Bun.spawn(cmd, { stdin: "ignore", stdout: Bun.file(log), stderr: Bun.file(errFile) });
  let seen = 0;
  const look = async () => {
    const f = Bun.file(log);
    if (!(await f.exists()) || f.size <= seen) return;
    const fresh = await f.slice(seen).text();
    seen = f.size;
    for (const l of fresh.split(/[\r\n]+/)) if (l) onLine(l);
  };
  const timer = setInterval(() => void look().catch(() => {}), 500);
  try {
    const code = await p.exited;
    return { code, err: await textOf(errFile) };
  } finally {
    clearInterval(timer);
    rmSync(log, { force: true });
    rmSync(errFile, { force: true });
  }
};
