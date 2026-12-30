const fs = require('fs');
const path = require('path');

const USE_POSTGRES = Boolean(process.env.DATABASE_URL);
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'billing.sqlite');

const SCHEMA_POSTGRES = `
  CREATE TABLE IF NOT EXISTS customers (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    gst TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT '',
    state_code TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id BIGSERIAL PRIMARY KEY,
    invoice_no INTEGER NOT NULL UNIQUE,
    customer_id BIGINT REFERENCES customers(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL,
    customer_address TEXT NOT NULL DEFAULT '',
    customer_gst TEXT NOT NULL DEFAULT '',
    customer_state TEXT NOT NULL DEFAULT '',
    customer_state_code TEXT NOT NULL DEFAULT '',
    payment_terms TEXT NOT NULL DEFAULT 'Advance',
    po_no TEXT NOT NULL DEFAULT '',
    enquiry_date TEXT NOT NULL DEFAULT '',
    invoice_date TEXT NOT NULL,
    vehicle_no TEXT NOT NULL DEFAULT '',
    tax_mode TEXT NOT NULL DEFAULT 'local',
    subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
    cgst DOUBLE PRECISION NOT NULL DEFAULT 0,
    sgst DOUBLE PRECISION NOT NULL DEFAULT 0,
    igst DOUBLE PRECISION NOT NULL DEFAULT 0,
    round_off DOUBLE PRECISION NOT NULL DEFAULT 0,
    grand_total DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS invoice_items (
    id BIGSERIAL PRIMARY KEY,
    invoice_id BIGINT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL,
    description TEXT NOT NULL,
    hsn TEXT NOT NULL DEFAULT '',
    rate DOUBLE PRECISION NOT NULL DEFAULT 0,
    qty DOUBLE PRECISION NOT NULL DEFAULT 0,
    taxable_amount DOUBLE PRECISION NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_invoices_invoice_date ON invoices(invoice_date);
  CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON invoice_items(invoice_id);
`;

const SCHEMA_SQLITE = `
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT DEFAULT '',
    gst TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    state TEXT DEFAULT '',
    state_code TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_no INTEGER NOT NULL UNIQUE,
    customer_id INTEGER,
    customer_name TEXT NOT NULL,
    customer_address TEXT DEFAULT '',
    customer_gst TEXT DEFAULT '',
    customer_state TEXT DEFAULT '',
    customer_state_code TEXT DEFAULT '',
    payment_terms TEXT DEFAULT 'Advance',
    po_no TEXT DEFAULT '',
    enquiry_date TEXT DEFAULT '',
    invoice_date TEXT NOT NULL,
    vehicle_no TEXT DEFAULT '',
    tax_mode TEXT NOT NULL DEFAULT 'local',
    subtotal REAL NOT NULL DEFAULT 0,
    cgst REAL NOT NULL DEFAULT 0,
    sgst REAL NOT NULL DEFAULT 0,
    igst REAL NOT NULL DEFAULT 0,
    round_off REAL NOT NULL DEFAULT 0,
    grand_total REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS invoice_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL,
    line_no INTEGER NOT NULL,
    description TEXT NOT NULL,
    hsn TEXT DEFAULT '',
    rate REAL NOT NULL DEFAULT 0,
    qty REAL NOT NULL DEFAULT 0,
    taxable_amount REAL NOT NULL DEFAULT 0,
    FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_invoices_invoice_date ON invoices(invoice_date);
  CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON invoice_items(invoice_id);
`;

// Convert positional `?` placeholders to PostgreSQL `$1, $2, ...`.
function toPgSql(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function normalizeRow(row) {
  if (!row) return null;
  const numericFields = [
    'id', 'invoice_no', 'customer_id', 'invoice_id', 'line_no',
    'subtotal', 'cgst', 'sgst', 'igst', 'round_off', 'grand_total',
    'rate', 'qty', 'taxable_amount', 'nextInvoice', 'n',
  ];
  const out = { ...row };
  for (const field of numericFields) {
    if (out[field] !== undefined && out[field] !== null) {
      const parsed = Number(out[field]);
      if (Number.isFinite(parsed)) out[field] = parsed;
    }
  }
  // PostgreSQL lowercases unquoted aliases like nextInvoice -> nextinvoice.
  if (out.nextinvoice !== undefined && out.nextInvoice === undefined) {
    out.nextInvoice = Number(out.nextinvoice);
  }
  return out;
}

let pgPool = null;
let sqliteDb = null;
let initPromise = null;

function persistSqlite() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_PATH, Buffer.from(sqliteDb.export()));
}

async function createPostgresAdapter() {
  const { Pool } = require('pg');
  const needsSsl = !/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL);
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: needsSsl ? { rejectUnauthorized: false } : false,
    max: 5,
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 10000,
  });

  await pgPool.query(SCHEMA_POSTGRES);

  return {
    mode: 'postgres',
    label: 'PostgreSQL (Supabase)',
    async all(sql, params = []) {
      const result = await pgPool.query(toPgSql(sql), params);
      return result.rows.map(normalizeRow);
    },
    async get(sql, params = []) {
      const result = await pgPool.query(toPgSql(sql), params);
      return normalizeRow(result.rows[0] || null);
    },
    async run(sql, params = []) {
      await pgPool.query(toPgSql(sql), params);
    },
    async insert(sql, params = []) {
      const pgSql = `${toPgSql(sql.trim().replace(/;$/, ''))} RETURNING id`;
      const result = await pgPool.query(pgSql, params);
      return result.rows[0] ? Number(result.rows[0].id) : null;
    },
    async persist() {},
    async withTransaction(fn) {
      const client = await pgPool.connect();
      const tx = {
        async all(sql, params = []) {
          const result = await client.query(toPgSql(sql), params);
          return result.rows.map(normalizeRow);
        },
        async get(sql, params = []) {
          const result = await client.query(toPgSql(sql), params);
          return normalizeRow(result.rows[0] || null);
        },
        async run(sql, params = []) {
          await client.query(toPgSql(sql), params);
        },
        async insert(sql, params = []) {
          const pgSql = `${toPgSql(sql.trim().replace(/;$/, ''))} RETURNING id`;
          const result = await client.query(pgSql, params);
          return result.rows[0] ? Number(result.rows[0].id) : null;
        },
      };
      try {
        await client.query('BEGIN');
        const value = await fn(tx);
        await client.query('COMMIT');
        return value;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

async function createSqliteAdapter() {
  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  sqliteDb = fs.existsSync(DB_PATH)
    ? new SQL.Database(new Uint8Array(fs.readFileSync(DB_PATH)))
    : new SQL.Database();

  sqliteDb.run('PRAGMA foreign_keys = ON');
  sqliteDb.exec(SCHEMA_SQLITE);
  persistSqlite();

  const adapter = {
    mode: 'sqlite',
    label: 'SQLite (backend/data/billing.sqlite)',
    file: DB_PATH,
    async all(sql, params = []) {
      const statement = sqliteDb.prepare(sql);
      try {
        statement.bind(params);
        const result = [];
        while (statement.step()) result.push(normalizeRow(statement.getAsObject()));
        return result;
      } finally {
        statement.free();
      }
    },
    async get(sql, params = []) {
      const list = await adapter.all(sql, params);
      return list[0] || null;
    },
    async run(sql, params = []) {
      sqliteDb.run(sql, params);
    },
    async insert(sql, params = []) {
      sqliteDb.run(sql, params);
      return sqliteDb.exec('SELECT last_insert_rowid() AS id')[0]?.values?.[0]?.[0] ?? null;
    },
    async persist() {
      persistSqlite();
    },
    async withTransaction(fn) {
      sqliteDb.run('BEGIN TRANSACTION');
      try {
        const value = await fn(adapter);
        sqliteDb.run('COMMIT');
        persistSqlite();
        return value;
      } catch (err) {
        try { sqliteDb.run('ROLLBACK'); } catch {}
        throw err;
      }
    },
  };

  return adapter;
}

function getDb() {
  if (!initPromise) {
    initPromise = (USE_POSTGRES ? createPostgresAdapter() : createSqliteAdapter()).catch(err => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

module.exports = { getDb, DB_PATH, USE_POSTGRES };
