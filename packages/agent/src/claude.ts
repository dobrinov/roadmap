import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Whether Claude Code on this machine can do work for the app. */
export type ClaudeStatus =
  | { state: 'ready'; path: string; email?: string }
  | { state: 'signed-out'; path: string }
  | { state: 'missing' };

function run(file: string, args: string[], timeout = 10_000): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, env: process.env }, (err, stdout) => resolve({ ok: !err, out: String(stdout ?? '') }));
  });
}

/**
 * Where the `claude` command is. An app started from the Dock or Finder doesn't get the PATH a
 * terminal has, so look in the usual install places first, then ask a login shell.
 */
export async function findClaude(): Promise<string | null> {
  const home = homedir();
  const win = process.platform === 'win32';
  const candidates = [
    process.env.CLAUDE_CODE_PATH,
    join(home, '.local', 'bin', win ? 'claude.exe' : 'claude'),
    join(home, '.claude', 'local', win ? 'claude.exe' : 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
    join(home, '.npm-global', 'bin', 'claude'),
    join(home, '.bun', 'bin', 'claude'),
  ].filter((p): p is string => !!p);
  for (const p of candidates) if (existsSync(p)) return p;
  if (win) {
    const r = await run('where', ['claude']);
    return r.ok ? r.out.split(/\r?\n/)[0]!.trim() || null : null;
  }
  const shell = process.env.SHELL || '/bin/zsh';
  const r = await run(shell, ['-ilc', 'command -v claude'], 8_000);
  const found = r.out.trim().split('\n').pop()?.trim();
  return r.ok && found && existsSync(found) ? found : null;
}

/** Finds Claude Code and asks it whether someone is signed in. */
export async function claudeStatus(): Promise<ClaudeStatus> {
  const path = await findClaude();
  if (!path) return { state: 'missing' };
  const r = await run(path, ['auth', 'status']);
  try {
    const s = JSON.parse(r.out) as { loggedIn?: boolean; email?: string };
    return s.loggedIn ? { state: 'ready', path, email: s.email } : { state: 'signed-out', path };
  } catch {
    // An older Claude Code without JSON output: trust the exit code.
    return r.ok ? { state: 'ready', path } : { state: 'signed-out', path };
  }
}
