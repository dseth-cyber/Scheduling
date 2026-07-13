// config.ts — reads scheduler_config key/value rows (db/migrations/003_config.sql).
// Shared by server.ts (API + warnings) and scheduler-pg.ts (enforcement) so
// there is exactly one place that knows the config keys and their defaults.
import { PgDb } from './db-pg';

export type ConfigKey = 'aging_max_rolls' | 'idle_timeout_minutes';

const DEFAULTS: Record<ConfigKey, number> = { aging_max_rolls: 144, idle_timeout_minutes: 30 };

interface ConfigRow { value: string }

export async function getConfigNumber(db: PgDb, key: ConfigKey): Promise<number> {
  const row = await db.prepare<ConfigRow>('SELECT value FROM scheduler_config WHERE key=?').get(key);
  const n = row ? Number(row.value) : NaN;
  return Number.isFinite(n) ? n : DEFAULTS[key];
}

export { DEFAULTS };
