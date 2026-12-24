#!/usr/bin/env node
// Owner's rule (2026-12-24): every fix made to the live site while the pages are being unified is carried into the unified
// version by itself. This check fails when the current branch lacks a commit of a branch the live site is built from.
//   node scripts/site/check-carried.mjs [--no-fetch] [branch ...]     (default: master streamer-pass)
// A fix to a page file that the unified version has deleted stops the merge with a conflict, so it cannot be lost silently.
import { execFileSync } from 'node:child_process';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const args = process.argv.slice(2);
const branches = args.filter((a) => !a.startsWith('--'));
if (branches.length === 0) branches.push('master', 'streamer-pass');
if (!args.includes('--no-fetch')) git('fetch', '-q', 'origin', ...branches.map((b) => `+refs/heads/${b}:refs/remotes/origin/${b}`));
let missing = 0;
for (const b of branches) {
  const log = git('log', '--oneline', '--no-merges', `HEAD..origin/${b}`);
  if (!log) continue;
  missing += log.split('\n').length;
  console.error(`check-carried: not in this branch yet, from ${b}:\n${log}`);
}
if (missing) process.exit(1);
console.log(`check-carried: every commit of ${branches.join(', ')} is here`);
