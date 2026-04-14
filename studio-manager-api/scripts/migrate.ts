import { connectDatabase, db, disconnectDatabase } from '../src/config/database';
import { readdirSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';

// ─── Migration tracking ──────────────────────────────────────────────────────

const MIGRATION_TABLE = '_migrations';

async function ensureMigrationTable(): Promise<void> {
  await db.query(`
    DEFINE TABLE IF NOT EXISTS ${MIGRATION_TABLE} SCHEMAFULL;
    DEFINE FIELD name ON ${MIGRATION_TABLE} TYPE string;
    DEFINE FIELD applied_at ON ${MIGRATION_TABLE} TYPE datetime VALUE time::now();
    DEFINE INDEX migration_name ON ${MIGRATION_TABLE} FIELDS name UNIQUE;
  `);
}

async function getAppliedMigrations(): Promise<Set<string>> {
  const [result] = await db.query<Array<{ name: string }>[]>(
    `SELECT name FROM type::table($table)`,
    { table: MIGRATION_TABLE },
  );
  return new Set((result ?? []).map((r) => r.name));
}

async function recordMigration(name: string): Promise<void> {
  await db.query(
    `CREATE type::table($table) CONTENT $data`,
    { table: MIGRATION_TABLE, data: { name } },
  );
}

// ─── Migration runner ────────────────────────────────────────────────────────

async function migrate(): Promise<void> {
  console.log('Running migrations...');

  await connectDatabase();
  await ensureMigrationTable();

  const applied = await getAppliedMigrations();
  let count = 0;

  // 1. Run numbered migrations from scripts/migrations/ (if any)
  const migrationsDir = join(process.cwd(), 'scripts', 'migrations');
  if (existsSync(migrationsDir)) {
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.surql'))
      .sort(); // lexicographic: 001_init.surql, 002_add_index.surql, ...

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = readFileSync(join(migrationsDir, file), 'utf-8');
      await db.query(sql);
      await recordMigration(file);
      console.log(`  ✅ Applied: ${file}`);
      count++;
    }
  }

  // 2. Run feature schema definitions (idempotent DEFINE statements)
  const featuresDir = join(process.cwd(), 'src', 'features');
  if (existsSync(featuresDir)) {
    const features = readdirSync(featuresDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);

    for (const feature of features) {
      const schemaPath = join(featuresDir, feature, 'schema.surql');
      if (existsSync(schemaPath)) {
        const schema = readFileSync(schemaPath, 'utf-8');
        await db.query(schema);
        console.log(`  ✅ Schema: ${feature}`);
      }
    }
  }

  // 3. Run relation schema definitions (must run AFTER feature schemas)
  const relationsDir = join(process.cwd(), 'src', 'relations');
  if (existsSync(relationsDir)) {
    const relations = readdirSync(relationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);

    for (const relation of relations) {
      const schemaPath = join(relationsDir, relation, 'schema.surql');
      if (existsSync(schemaPath)) {
        const schema = readFileSync(schemaPath, 'utf-8');
        await db.query(schema);
        console.log(`  ✅ Schema: ${relation} (relation)`);
      }
    }
  }

  await disconnectDatabase();
  console.log(`Migration complete! (${count} new migration${count === 1 ? '' : 's'} applied)`);
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
