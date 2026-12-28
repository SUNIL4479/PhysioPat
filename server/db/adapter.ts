import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

export type DatabaseDialect = 'sqlite' | 'postgres';

export interface RunResult {
  changes: number;
}

export interface Statement {
  get(...params: unknown[]): Promise<Record<string, unknown> | undefined>;
  all(...params: unknown[]): Promise<Array<Record<string, unknown>>>;
  run(...params: unknown[]): Promise<RunResult>;
}

export interface DbAdapter {
  readonly dialect: DatabaseDialect;
  prepare(sql: string): Statement;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

class SqliteAdapter implements DbAdapter {
  readonly dialect = 'sqlite';

  constructor(private readonly db: DatabaseSync) {}

  prepare(sql: string): Statement {
    const statement = this.db.prepare(sql);
    return {
      get: async (...params: unknown[]) => statement.get(...(params as never[])) as Record<string, unknown> | undefined,
      all: async (...params: unknown[]) => statement.all(...(params as never[])) as Array<Record<string, unknown>>,
      run: async (...params: unknown[]) => ({ changes: Number(statement.run(...(params as never[])).changes) }),
    };
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

const transactionClients = new AsyncLocalStorage<pg.PoolClient>();

class PostgresAdapter implements DbAdapter {
  readonly dialect = 'postgres';

  constructor(private readonly pool: pg.Pool) {}

  private translate(sql: string, params: unknown[]): { text: string; values: unknown[] } {
    let index = 0;
    let text = sql.replace(/\?/g, () => `$${++index}`);
    if (/^\s*INSERT\s+OR\s+IGNORE/i.test(text)) {
      text = text
        .replace(/INSERT\s+OR\s+IGNORE/i, 'INSERT')
        .replace(/;?\s*$/, ' ON CONFLICT DO NOTHING');
    }
    return { text, values: params };
  }

  private async client(): Promise<pg.PoolClient | pg.Pool> {
    return transactionClients.getStore() ?? this.pool;
  }

  prepare(sql: string): Statement {
    return {
      get: async (...params: unknown[]) => {
        const { text, values } = this.translate(sql, params);
        const result = await (await this.client()).query(text, values);
        return result.rows[0] as Record<string, unknown> | undefined;
      },
      all: async (...params: unknown[]) => {
        const { text, values } = this.translate(sql, params);
        const result = await (await this.client()).query(text, values);
        return result.rows as Array<Record<string, unknown>>;
      },
      run: async (...params: unknown[]) => {
        const { text, values } = this.translate(sql, params);
        const result = await (await this.client()).query(text, values);
        return { changes: result.rowCount ?? 0 };
      },
    };
  }

  async exec(sql: string): Promise<void> {
    const normalized = sql.trim();
    const upper = normalized.toUpperCase().replace(/\s+/g, ' ');

    if (upper === 'BEGIN' || upper === 'BEGIN TRANSACTION' || upper === 'BEGIN IMMEDIATE') {
      if (!transactionClients.getStore()) {
        const client = await this.pool.connect();
        transactionClients.enterWith(client);
        await client.query('BEGIN');
      }
      return;
    }
    if (upper === 'COMMIT' || upper === 'ROLLBACK') {
      const client = transactionClients.getStore();
      if (client) {
        await client.query(upper);
        client.release();
        transactionClients.disable();
      }
      return;
    }
    if (upper.startsWith('PRAGMA')) return;

    const { text } = this.translate(normalized, []);
    if (text) {
      await (await this.client()).query(text);
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export interface DatabaseConfig {
  driver?: DatabaseDialect;
  path?: string;
  url?: string;
  poolMax?: number;
}

export async function createDatabase(config: DatabaseConfig = {}): Promise<DbAdapter> {
  const driver =
    config.driver ??
    (process.env.DB_DRIVER?.trim().toLowerCase() === 'postgres' ? 'postgres' : 'sqlite');

  if (driver === 'postgres') {
    const url = config.url ?? process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is required when DB_DRIVER=postgres');
    }
    const max = config.poolMax ?? Number(process.env.DB_POOL_MAX || 10);
    const pool = new pg.Pool({ connectionString: url, max });
    return new PostgresAdapter(pool);
  }

  const dbPath = config.path ?? process.env.SQLITE_PATH ?? path.resolve(process.cwd(), 'data', 'physioconnect.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  return new SqliteAdapter(db);
}
