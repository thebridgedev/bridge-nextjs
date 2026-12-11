// The default look is bridge-react's stylesheet, as it ships: copied from the exact bridge-react this package depends
// on, so `@nebulr-group/bridge-nextjs/styles` works in an app that never names bridge-react (a test keeps them equal).
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', 'package.json'));
const from = join(dirname(require.resolve('@nebulr-group/bridge-react/package.json')), 'dist', 'styles.css');
const to = join(here, '..', 'dist', 'styles.css');
mkdirSync(dirname(to), { recursive: true });
copyFileSync(from, to);
console.log(`styles.css from ${from}`);
