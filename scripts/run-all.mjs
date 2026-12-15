import { spawnSync } from 'node:child_process';
import process from 'node:process';

const mode = process.argv[2] ?? 'build';
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runWorkspace(workspace, script) {
  console.log(`\n>>> [${workspace}] running "${script}"`);
  const result = spawnSync(npmBin, ['--workspace', workspace, 'run', script], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (mode === 'build:shared') {
  runWorkspace('@carto/shared', 'build');
} else if (mode === 'build') {
  runWorkspace('@carto/shared', 'build');
  runWorkspace('@carto/server', 'build');
  runWorkspace('@carto/customer', 'build');
  runWorkspace('@carto/delivery', 'build');
  runWorkspace('@carto/merchant', 'build');
  runWorkspace('@carto/admin', 'build');
  console.log('\n>>> All Carto workspaces built successfully.');
} else if (mode === 'test') {
  runWorkspace('@carto/shared', 'build');
  runWorkspace('@carto/server', 'test');
} else {
  console.error(`Unknown mode: ${mode}`);
  process.exit(1);
}
