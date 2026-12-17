import { spawnSync } from 'node:child_process';
import path from 'node:path';

const viteBin = path.resolve(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');

function runViteBuild(label, extraEnv = {}, extraArgs = []) {
  console.log(`[build-e2e] Building ${label}...`);
  const res = spawnSync(process.execPath, [viteBin, 'build', ...extraArgs], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ...extraEnv,
    },
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runViteBuild('Hub (dist)', { VITE_APP_MODE: 'hub' });
runViteBuild('Standalone Studio (dist-studio)', { VITE_APP_MODE: 'studio' }, [
  '--outDir',
  'dist-studio',
]);
