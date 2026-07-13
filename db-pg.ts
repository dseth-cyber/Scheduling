/**
 * db-pg.ts — thin async Postgres wrapper exposing a prepare().run()/.get()/.all()
 * shape close to db-compat.js's better-sqlite3-style API, so scheduler.js's call
 * sites ported to scheduler-pg.ts with a minimal, easy-to-review diff (mostly
 * adding `async`/`await`) rather than a full rewrite.
 *
 * SQL strings keep sqlite-style `?` placeholders and are auto-converted to
 * Postgres `$1,$2,...` — this lets queries be copied from scheduler.js nearly
 * verbatim instead of hand-renumbering every placeholder (a common source of
 * silent bugs when porting by hand).
 *
 * Runs on a single Client (not a Pool): the engine relies on BEGIN/COMMIT
 * transactions spanning multiple statements, which requires every statement
 * in a transaction to share one connection.
 *
 * get()/all() are generic — call sites CAN pin down a row shape
 * (`db.prepare<JobOrder>(sql).get(id)`) where it's worth it; left as
 * `unknown` by default rather than forcing every one of this codebase's ~30
 * ad-hoc SQL queries to be exhaustively typed against a schema-derived type
 * (that needs a codegen step this project doesn't have yet).
 */
import { Client } from 'pg';

function toPg(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

export class PgStatement<Row = unknown> {
  private _client: Client;
  private _sql: string;

  constructor(client: Client, sql: string) {
    this._client = client;
    this._sql = toPg(sql);
  }

  private _params(args: unknown[]): unknown[] {
    return args.flat().map(v => v === undefined ? null : v);
  }

  async run(...args: unknown[]): Promise<{ rowCount: number; rows: Row[] }> {
    const res = await this._client.query(this._sql, this._params(args));
    return { rowCount: res.rowCount ?? 0, rows: res.rows };
  }

  async get(...args: unknown[]): Promise<Row | null> {
    const res = await this._client.query(this._sql, this._params(args));
    return (res.rows[0] as Row) ?? null;
  }

  async all(...args: unknown[]): Promise<Row[]> {
    const res = await this._client.query(this._sql, this._params(args));
    return res.rows;
  }
}

export class PgDb {
  private _client: Client;

  constructor(client: Client) { this._client = client; }

  prepare<Row = unknown>(sql: string): PgStatement<Row> {
    return new PgStatement<Row>(this._client, sql);
  }

  async exec(sql: string): Promise<this> {
    await this._client.query(sql);
    return this;
  }

  async close(): Promise<void> {
    await this._client.end();
  }
}

export async function connect(connectionString?: string): Promise<PgDb> {
  const client = new Client({ connectionString: connectionString || process.env.DATABASE_URL });
  await client.connect();
  return new PgDb(client);
}
