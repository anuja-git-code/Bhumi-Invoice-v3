const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const app = express();
const PORT = Number(process.env.PORT || 5000);
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'billing.sqlite');

app.use(cors({ origin: true }));
app.use(express.json({ limit: '2mb' }));

let db;

function persistDatabase() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
}

function rows(sql, params = []) {
  const statement = db.prepare(sql);
  try {
    statement.bind(params);
    const result = [];
    while (statement.step()) result.push(statement.getAsObject());
    return result;
  } finally {
    statement.free();
  }
}

function row(sql, params = []) {
  return rows(sql, params)[0] || null;
}

function run(sql, params = []) {
  db.run(sql, params);
  return db.exec('SELECT last_insert_rowid() AS id')[0]?.values?.[0]?.[0] ?? null;
}

function getInvoice(id) {
  const invoice = row('SELECT * FROM invoices WHERE id = ?', [id]);
  if (!invoice) return null;
  invoice.items = rows('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY line_no', [id]);
  invoice.customer = {
    id: invoice.customer_id,
    name: invoice.customer_name,
    address: invoice.customer_address,
    gst: invoice.customer_gst,
    state: invoice.customer_state,
    stateCode: invoice.customer_state_code,
  };
  invoice.totals = {
    total: invoice.subtotal,
    cgst: invoice.cgst,
    sgst: invoice.sgst,
    igst: invoice.igst,
    roundOff: invoice.round_off,
    grand: invoice.grand_total,
  };
  invoice.paymentTerms = invoice.payment_terms;
  return invoice;
}

async function initializeDatabase() {
  const SQL = await initSqlJs();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = fs.existsSync(DB_PATH)
    ? new SQL.Database(new Uint8Array(fs.readFileSync(DB_PATH)))
    : new SQL.Database();

  db.run('PRAGMA foreign_keys = ON');
  db.exec(`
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
  `);
  persistDatabase();
}

app.get('/', (req, res) => {
  res.json({ status: 'Backend Running', db: 'Connected', database: 'SQLite', file: 'backend/data/billing.sqlite' });
});

app.get('/health', (req, res) => res.json({ status: 'ok', database: 'SQLite connected' }));

app.get('/next-invoice', (req, res) => {
  const result = row('SELECT COALESCE(MAX(invoice_no), 847) + 1 AS nextInvoice FROM invoices');
  res.json({ invoiceNo: result.nextInvoice });
});

app.get('/customers', (req, res) => {
  res.json(rows('SELECT * FROM customers ORDER BY name COLLATE NOCASE'));
});

app.post('/save-customer', (req, res) => {
  try {
    const { name, address = '', gst = '', phone = '', state = '', stateCode = '' } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'Customer name is required.' });
    const id = run(
      `INSERT INTO customers (name, address, gst, phone, state, state_code) VALUES (?, ?, ?, ?, ?, ?)`,
      [String(name).trim(), address, String(gst).toUpperCase(), phone, state, stateCode]
    );
    persistDatabase();
    res.status(201).json({ message: 'Customer saved', customer: row('SELECT * FROM customers WHERE id = ?', [id]) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/customers/:id', (req, res) => {
  try {
    const { name, address = '', gst = '', phone = '', state = '', stateCode = '' } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'Customer name is required.' });
    db.run(
      `UPDATE customers SET name = ?, address = ?, gst = ?, phone = ?, state = ?, state_code = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [String(name).trim(), address, String(gst).toUpperCase(), phone, state, stateCode, Number(req.params.id)]
    );
    persistDatabase();
    res.json({ message: 'Customer updated', customer: row('SELECT * FROM customers WHERE id = ?', [Number(req.params.id)]) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/customers/:id', (req, res) => {
  try {
    db.run('DELETE FROM customers WHERE id = ?', [Number(req.params.id)]);
    persistDatabase();
    res.json({ message: 'Customer deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/save-invoice', (req, res) => {
  try {
    const body = req.body || {};
    const customer = body.customer || {};
    const items = Array.isArray(body.items) ? body.items : [];
    if (!String(customer.name || '').trim()) return res.status(400).json({ error: 'Please enter the customer name.' });
    const validItems = items.filter(item => String(item.description ?? item.desc ?? '').trim());
    if (!validItems.length) return res.status(400).json({ error: 'Please add at least one item description.' });

    let customerId = customer.id ? Number(customer.id) : null;
    if (customerId && !row('SELECT id FROM customers WHERE id = ?', [customerId])) customerId = null;
    if (!customerId) {
      const existingCustomer = row('SELECT id FROM customers WHERE lower(name) = lower(?) ORDER BY id LIMIT 1', [String(customer.name).trim()]);
      customerId = existingCustomer?.id || null;
    }
    if (customerId) {
      db.run(
        `UPDATE customers SET name = ?, address = ?, gst = ?, state = ?, state_code = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [customer.name, customer.address || '', String(customer.gst || '').toUpperCase(), customer.state || '', customer.stateCode || '', customerId]
      );
    } else {
      customerId = run(
        `INSERT INTO customers (name, address, gst, state, state_code) VALUES (?, ?, ?, ?, ?)`,
        [String(customer.name).trim(), customer.address || '', String(customer.gst || '').toUpperCase(), customer.state || '', customer.stateCode || '']
      );
    }

    const subtotal = validItems.reduce((sum, item) => sum + (Number(item.rate) || 0) * (Number(item.qty) || 0), 0);
    const taxMode = body.taxMode === 'inter' ? 'inter' : 'local';
    const cgst = taxMode === 'local' ? subtotal * 0.09 : 0;
    const sgst = taxMode === 'local' ? subtotal * 0.09 : 0;
    const igst = taxMode === 'inter' ? subtotal * 0.18 : 0;
    const beforeRound = subtotal + cgst + sgst + igst;
    const grandTotal = Math.round(beforeRound);
    const roundOff = grandTotal - beforeRound;
    const invoiceNo = Number(body.invoiceNo) || (row('SELECT COALESCE(MAX(invoice_no), 847) + 1 AS n FROM invoices').n);
    const invoiceDate = body.invoiceDate || new Date().toISOString().slice(0, 10);
    const id = run(
      `INSERT INTO invoices (
        invoice_no, customer_id, customer_name, customer_address, customer_gst, customer_state, customer_state_code,
        payment_terms, po_no, enquiry_date, invoice_date, vehicle_no, tax_mode,
        subtotal, cgst, sgst, igst, round_off, grand_total
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [invoiceNo, customerId, customer.name, customer.address || '', String(customer.gst || '').toUpperCase(), customer.state || '', customer.stateCode || '',
       body.paymentTerms || 'Advance', body.poNo || '', body.enquiryDate || '', invoiceDate, body.vehicleNo || '', taxMode,
       subtotal, cgst, sgst, igst, roundOff, grandTotal]
    );

    validItems.forEach((item, index) => {
      const rate = Number(item.rate) || 0;
      const qty = Number(item.qty) || 0;
      db.run(
        `INSERT INTO invoice_items (invoice_id, line_no, description, hsn, rate, qty, taxable_amount) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, index + 1, String(item.description ?? item.desc), item.hsn || '', rate, qty, rate * qty]
      );
    });

    persistDatabase();
    res.status(201).json({ message: 'Invoice saved to this computer', invoice: getInvoice(id) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/invoices', (req, res) => {
  const invoices = rows('SELECT * FROM invoices ORDER BY invoice_date DESC, id DESC');
  res.json(invoices.map(invoice => ({
    ...invoice,
    customer: { id: invoice.customer_id, name: invoice.customer_name, address: invoice.customer_address, gst: invoice.customer_gst, state: invoice.customer_state, stateCode: invoice.customer_state_code },
    totals: { total: invoice.subtotal, cgst: invoice.cgst, sgst: invoice.sgst, igst: invoice.igst, roundOff: invoice.round_off, grand: invoice.grand_total },
    paymentTerms: invoice.payment_terms,
    items: rows('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY line_no', [invoice.id]),
  })));
});

app.get('/invoices/:id', (req, res) => {
  const invoice = getInvoice(Number(req.params.id));
  if (!invoice) return res.status(404).json({ error: 'Invoice not found.' });
  res.json(invoice);
});

app.delete('/invoices/:id', (req, res) => {
  try {
    db.run('DELETE FROM invoices WHERE id = ?', [Number(req.params.id)]);
    persistDatabase();
    res.json({ message: 'Invoice deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Billing System API running at http://localhost:${PORT}`);
      console.log(`SQLite database connected: ${DB_PATH}`);
    });
  })
  .catch(error => {
    console.error('Could not initialize SQLite database:', error);
    process.exit(1);
  });

module.exports = app;
