const express = require('express');
const cors = require('cors');
const { getDb } = require('./db');

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(cors({ origin: true, exposedHeaders: ['X-Storage-Mode'] }));
app.use(express.json({ limit: '2mb' }));

function formatInvoice(invoice, items = []) {
  if (!invoice) return null;
  return {
    ...invoice,
    items,
    customer: {
      id: invoice.customer_id,
      name: invoice.customer_name,
      address: invoice.customer_address,
      gst: invoice.customer_gst,
      state: invoice.customer_state,
      stateCode: invoice.customer_state_code,
    },
    totals: {
      total: invoice.subtotal,
      cgst: invoice.cgst,
      sgst: invoice.sgst,
      igst: invoice.igst,
      roundOff: invoice.round_off,
      grand: invoice.grand_total,
    },
    paymentTerms: invoice.payment_terms,
  };
}

async function getInvoiceById(db, id) {
  const invoice = await db.get('SELECT * FROM invoices WHERE id = ?', [id]);
  if (!invoice) return null;
  const items = await db.all('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY line_no', [id]);
  return formatInvoice(invoice, items);
}

// Attach initialized DB adapter and expose active storage mode header.
app.use(async (req, res, next) => {
  try {
    req.db = await getDb();
    res.setHeader('X-Storage-Mode', req.db.mode);
    next();
  } catch (error) {
    console.error('Database initialization error:', error);
    res.status(500).json({ error: 'Database connection failed. Check DATABASE_URL and try again.' });
  }
});

const router = express.Router();

router.get('/', (req, res) => {
  res.json({
    status: 'Backend Running',
    db: 'Connected',
    database: req.db.label,
    storageMode: req.db.mode,
    ...(req.db.mode === 'sqlite' ? { file: 'backend/data/billing.sqlite' } : {}),
  });
});

router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    database: `${req.db.label} connected`,
    storageMode: req.db.mode,
  });
});

router.get('/next-invoice', async (req, res) => {
  try {
    const result = await req.db.get('SELECT COALESCE(MAX(invoice_no), 847) + 1 AS nextInvoice FROM invoices');
    res.json({ invoiceNo: result.nextInvoice });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/customers', async (req, res) => {
  try {
    const orderSql = req.db.mode === 'postgres'
      ? 'SELECT * FROM customers ORDER BY LOWER(name), id'
      : 'SELECT * FROM customers ORDER BY name COLLATE NOCASE';
    res.json(await req.db.all(orderSql));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/save-customer', async (req, res) => {
  try {
    const { name, address = '', gst = '', phone = '', state = '', stateCode = '' } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'Customer name is required.' });
    const id = await req.db.insert(
      'INSERT INTO customers (name, address, gst, phone, state, state_code) VALUES (?, ?, ?, ?, ?, ?)',
      [String(name).trim(), address, String(gst).toUpperCase(), phone, state, stateCode]
    );
    await req.db.persist();
    const customer = await req.db.get('SELECT * FROM customers WHERE id = ?', [id]);
    res.status(201).json({ message: 'Customer saved', customer });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/customers/:id', async (req, res) => {
  try {
    const { name, address = '', gst = '', phone = '', state = '', stateCode = '' } = req.body || {};
    if (!String(name || '').trim()) return res.status(400).json({ error: 'Customer name is required.' });
    const id = Number(req.params.id);
    await req.db.run(
      'UPDATE customers SET name = ?, address = ?, gst = ?, phone = ?, state = ?, state_code = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [String(name).trim(), address, String(gst).toUpperCase(), phone, state, stateCode, id]
    );
    await req.db.persist();
    const customer = await req.db.get('SELECT * FROM customers WHERE id = ?', [id]);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });
    res.json({ message: 'Customer updated', customer });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/customers/:id', async (req, res) => {
  try {
    await req.db.run('DELETE FROM customers WHERE id = ?', [Number(req.params.id)]);
    await req.db.persist();
    res.json({ message: 'Customer deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/save-invoice', async (req, res) => {
  try {
    const body = req.body || {};
    const customer = body.customer || {};
    const items = Array.isArray(body.items) ? body.items : [];
    if (!String(customer.name || '').trim()) return res.status(400).json({ error: 'Please enter the customer name.' });
    const validItems = items.filter(item => String(item.description ?? item.desc ?? '').trim());
    if (!validItems.length) return res.status(400).json({ error: 'Please add at least one item description.' });

    const createdId = await req.db.withTransaction(async tx => {
      let customerId = customer.id ? Number(customer.id) : null;
      if (customerId && !(await tx.get('SELECT id FROM customers WHERE id = ?', [customerId]))) customerId = null;
      if (!customerId) {
        const existingCustomer = await tx.get(
          'SELECT id FROM customers WHERE LOWER(name) = LOWER(?) ORDER BY id LIMIT 1',
          [String(customer.name).trim()]
        );
        customerId = existingCustomer?.id || null;
      }

      if (customerId) {
        await tx.run(
          'UPDATE customers SET name = ?, address = ?, gst = ?, state = ?, state_code = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [String(customer.name).trim(), customer.address || '', String(customer.gst || '').toUpperCase(), customer.state || '', customer.stateCode || '', customerId]
        );
      } else {
        customerId = await tx.insert(
          'INSERT INTO customers (name, address, gst, state, state_code) VALUES (?, ?, ?, ?, ?)',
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
      const invoiceNo = Number(body.invoiceNo) || (await tx.get('SELECT COALESCE(MAX(invoice_no), 847) + 1 AS n FROM invoices')).n;
      const invoiceDate = body.invoiceDate || new Date().toISOString().slice(0, 10);

      const invoiceId = await tx.insert(
        `INSERT INTO invoices (
          invoice_no, customer_id, customer_name, customer_address, customer_gst, customer_state, customer_state_code,
          payment_terms, po_no, enquiry_date, invoice_date, vehicle_no, tax_mode,
          subtotal, cgst, sgst, igst, round_off, grand_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceNo, customerId, String(customer.name).trim(), customer.address || '',
          String(customer.gst || '').toUpperCase(), customer.state || '', customer.stateCode || '',
          body.paymentTerms || 'Advance', body.poNo || '', body.enquiryDate || '', invoiceDate,
          body.vehicleNo || '', taxMode, subtotal, cgst, sgst, igst, roundOff, grandTotal,
        ]
      );

      for (let index = 0; index < validItems.length; index += 1) {
        const item = validItems[index];
        const rate = Number(item.rate) || 0;
        const qty = Number(item.qty) || 0;
        await tx.run(
          'INSERT INTO invoice_items (invoice_id, line_no, description, hsn, rate, qty, taxable_amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [invoiceId, index + 1, String(item.description ?? item.desc), item.hsn || '', rate, qty, rate * qty]
        );
      }

      return invoiceId;
    });

    const saved = await getInvoiceById(req.db, createdId);
    res.status(201).json({
      message: req.db.mode === 'postgres' ? 'Invoice saved to cloud database' : 'Invoice saved to this computer',
      invoice: saved,
    });
  } catch (error) {
    if (error.code === '23505' || /UNIQUE constraint/i.test(String(error.message))) {
      return res.status(409).json({ error: `Invoice number ${req.body?.invoiceNo || ''} already exists. Click New to get the next number.` });
    }
    res.status(500).json({ error: error.message });
  }
});

router.get('/invoices', async (req, res) => {
  try {
    const invoices = await req.db.all('SELECT * FROM invoices ORDER BY invoice_date DESC, id DESC');
    if (!invoices.length) return res.json([]);
    const allItems = await req.db.all('SELECT * FROM invoice_items ORDER BY invoice_id, line_no');
    const itemsByInvoice = new Map();
    for (const item of allItems) {
      const key = Number(item.invoice_id);
      if (!itemsByInvoice.has(key)) itemsByInvoice.set(key, []);
      itemsByInvoice.get(key).push(item);
    }
    res.json(invoices.map(invoice => formatInvoice(invoice, itemsByInvoice.get(Number(invoice.id)) || [])));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/invoices/:id', async (req, res) => {
  try {
    const invoice = await getInvoiceById(req.db, Number(req.params.id));
    if (!invoice) return res.status(404).json({ error: 'Invoice not found.' });
    res.json(invoice);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/invoices/:id', async (req, res) => {
  try {
    await req.db.run('DELETE FROM invoices WHERE id = ?', [Number(req.params.id)]);
    await req.db.persist();
    res.json({ message: 'Invoice deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Mount at both "/" (local dev: http://localhost:5000/...) and "/api" (Vercel: https://app.vercel.app/api/...).
app.use('/api', router);
app.use('/', router);

if (require.main === module && !process.env.VERCEL) {
  getDb()
    .then(db => {
      app.listen(PORT, () => {
        console.log(`Billing System API running at http://localhost:${PORT}`);
        console.log(`Database connected: ${db.label}${db.file ? ` (${db.file})` : ''}`);
      });
    })
    .catch(error => {
      console.error('Could not initialize database:', error);
      process.exit(1);
    });
}

module.exports = app;
