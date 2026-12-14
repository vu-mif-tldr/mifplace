// Development only: a new database with a history to show the History mode with (MP-49).
//
// Usage: npm run db:seed:demo -w tools -- [file] [--replace]
//   file: data/history-demo.db by default; a relative name is taken from the repository root.
//   --replace: make it again where the file exists. Without it an existing file stops the
//   script, so the database of the app is not overwritten by mistake.
// Then: DB_PATH=./data/history-demo.db npm run dev (DB_PATH from the shell wins over .env).
//
// The history ends ten minutes before the script runs and starts four days earlier at 09:00,
// see demo-history.ts for what is painted when.
import { resolveFromRoot } from '@mifplace/db';
import { seedDemoDb } from './demo-history.js';

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const [name = 'data/history-demo.db', ...rest] = args.filter((arg) => arg !== '--replace');
if (rest.length > 0 || name.startsWith('-')) {
  console.error('Usage: seed-demo [file] [--replace]');
  process.exit(1);
}

const file = resolveFromRoot(name);
try {
  const events = seedDemoDb(file, { replace });
  console.log(`${events} events in ${file}`);
  console.log(`Now: DB_PATH=${name} npm run dev`);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
