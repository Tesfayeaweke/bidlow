import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { loadEnv } from '../config/env';
import { createDbPool } from './pool';

const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

async function ensureMigrationsTable(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export async function runMigrationsUp(
  pool: Pool,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR
): Promise<string[]> {
  await ensureMigrationsTable(pool);
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.up.sql'))
    .sort();

  const appliedRes = await pool.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations'
  );
  const applied = new Set(appliedRes.rows.map((r) => r.filename));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      newlyApplied.push(file);
    } finally {
      client.release();
    }
  }
  return newlyApplied;
}

export async function runMigrationsDown(
  pool: Pool,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR
): Promise<string[]> {
  await ensureMigrationsTable(pool);
  const appliedRes = await pool.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations ORDER BY filename DESC'
  );
  const rolledBack: string[] = [];

  for (const row of appliedRes.rows) {
    const downFile = row.filename.replace(/\.up\.sql$/, '.down.sql');
    const downPath = path.join(migrationsDir, downFile);
    if (!fs.existsSync(downPath)) {
      throw new Error(`Missing down migration file: ${downFile}`);
    }
    const sql = fs.readFileSync(downPath, 'utf8');
    const client = await pool.connect();
    try {
      await client.query(sql);
      await client.query('DELETE FROM schema_migrations WHERE filename = $1', [row.filename]);
      rolledBack.push(downFile);
    } finally {
      client.release();
    }
  }
  return rolledBack;
}

async function main(): Promise<void> {
  const dir = (process.argv[2] || 'up').toLowerCase();
  const env = loadEnv();
  const pool = createDbPool(env.DATABASE_URL);
  try {
    if (dir === 'down') {
      const files = await runMigrationsDown(pool);
      console.log('Rolled back migrations:', files);
    } else {
      const files = await runMigrationsUp(pool);
      console.log('Applied migrations:', files);
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
