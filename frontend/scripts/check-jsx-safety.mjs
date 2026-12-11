import { spawnSync } from 'node:child_process';
import path from 'node:path';

const tscBin = path.resolve(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc');
const res = spawnSync(
  process.execPath,
  [tscBin, '-p', 'tsconfig.app.json', '--checkJs', '--noEmit', '--pretty', 'false'],
  { encoding: 'utf8' },
);

if (res.error) {
  console.error('[check:jsx] Failed to invoke TypeScript compiler:', res.error.message);
  process.exit(1);
}

const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
const fatalCodeRe = /:\s*error\s+(TS(?:1\d{3}|2304|2305|2307|2448|2454|2552|2614)):/;

const fatalErrors = combined
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => fatalCodeRe.test(line));

if (fatalErrors.length > 0) {
  console.error(`[check:jsx] Found ${fatalErrors.length} fatal JS/JSX/TSX runtime safety error(s):`);
  for (const line of fatalErrors) {
    console.error(`  ${line}`);
  }
  process.exit(1);
}

console.log('[check:jsx] Passed: 0 ReferenceError/TDZ/syntax/missing-import errors.');
