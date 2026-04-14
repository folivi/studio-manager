/**
 * gen-client — emit an OpenAPI / typed-client snapshot the frontend can
 * consume.
 *
 * The MVP backend publishes a live OpenAPI document via
 * `@elysiajs/swagger` at `/swagger/json`. The frontend (`studio-manager-front`)
 * consumes that document. This script fetches the live document and writes
 * it to `scripts/openapi.json`, so the frontend build does not need the
 * backend to be running.
 *
 * Typed-client generation (eden-treaty / openapi-typescript) will be added
 * when the frontend is scaffolded. Until then this script is intentionally
 * a stub: it only snapshots the OpenAPI JSON.
 *
 * Usage:
 *   bun run gen:client                  (snapshot live server @ http://localhost:3000)
 *   API_URL=https://api.staging … bun run gen:client
 */

import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const API_URL = process.env.API_URL ?? 'http://localhost:3000';
const OUT_PATH = resolve(import.meta.dir, 'openapi.json');

async function main() {
  const url = `${API_URL}/swagger/json`;
  console.log(`↪ fetching ${url}`);
  let doc: unknown;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    doc = await res.json();
  } catch (err: any) {
    console.error(`\n❌ could not reach ${url}: ${err?.message ?? err}`);
    console.error('   Start the API first: `bun run dev`\n');
    process.exit(1);
  }
  await writeFile(OUT_PATH, JSON.stringify(doc, null, 2), 'utf-8');
  console.log(`✓ wrote ${OUT_PATH}`);
  console.log('  (typed-client generation arrives with the frontend scaffold)');
}

main();
