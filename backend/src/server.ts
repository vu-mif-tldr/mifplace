import { loadDotEnv } from '@mifplace/db';
import { startServer } from './boot.js';

// Settings come from the environment, then from .env in the repository root (see .env.example).
loadDotEnv();
await startServer();
