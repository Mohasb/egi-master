// Lanza Vitest normalizando la letra de unidad en Windows ("c:\" -> "C:\").
// Si la terminal abre la carpeta en minúscula, Vitest carga dos veces su runner y falla.
import { spawnSync } from 'node:child_process';

const cwd = process.platform === 'win32' ? process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase()) : process.cwd();
const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(r.status ?? 1);
