// zod compiles validators with `new Function` when it may. The extension's Content-Security-Policy
// forbids that, and even zod's guarded probe would report a CSP violation, so it is switched off
// before any schema runs. Every entry point imports this module first.
import { config } from 'zod';

config({ jitless: true });
