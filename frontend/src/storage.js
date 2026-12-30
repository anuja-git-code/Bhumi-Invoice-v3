import API_URL, { isGitHubPages, isLocalHost } from './config';

const CUSTOMERS_KEY = 'bhumi_billing_customers_v1';
const INVOICES_KEY = 'bhumi_billing_invoices_v1';
const COUNTERS_KEY = 'bhumi_billing_counters_v1';

// Use the HTTP API whenever API_URL is resolved (explicit REACT_APP_API_URL,
// localhost backend, or same-origin /api on Vercel/custom domain).
export const shouldUseRemoteApi = () => Boolean(API_URL);

let activeStorageMode = shouldUseRemoteApi()
  ? (isLocalHost() ? 'sqlite' : 'postgres')
  : 'browser';
const modeListeners = new Set();

export function getStorageMode() {
  return activeStorageMode;
}

export function subscribeStorageMode(listener) {
  modeListeners.add(listener);
  return () => modeListeners.delete(listener);
}

function setStorageMode(mode) {
  if (activeStorageMode === mode) return;
  activeStorageMode = mode;
  modeListeners.forEach(listener => listener(mode));
}

function readJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function nextId(bucket) {
  const counters = readJson(COUNTERS_KEY, { customer: 0, invoice: 0, item: 0 });
  const id = (Number(counters[bucket]) || 0) + 1;
  counters[bucket] = id;
  writeJson(COUNTERS_KEY, counters);
  return id;
}

function getLocalCustomers() {
  const customers = readJson(CUSTOMERS_KEY, []);
  return [...customers].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
}

function getLocalInvoices() {
  const invoices = readJson(INVOICES_KEY, []);
  return [...invoices].sort((a, b) => {
    const dateCmp = String(b.invoice_date || '').localeCompare(String(a.invoice_date || ''));
    return dateCmp !== 0 ? dateCmp : Number(b.id || 0) - Number(a.id || 0);
  });
}

function getNextInvoiceNo() {
  const invoices = readJson(INVOICES_KEY, []);
  const maxNo = invoices.reduce((max, inv) => Math.max(max, Number(inv.invoice_no) || 0), 847);
  return maxNo + 1;
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    storageMode: 'browser',
    async json() {
      return body;
    },
  };
}

function formatInvoice(invoice) {
  return {
    ...invoice,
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
    items: Array.isArray(invoice.items) ? invoice.items : [],
  };
}

function handleLocalRequest(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const body = options.body ? (typeof options.body === 'string' ? JSON.parse(options.body) : options.body) : {};
  const now = new Date().toISOString();

  if (method === 'GET' && path === '/next-invoice') {
    return jsonResponse({ invoiceNo: getNextInvoiceNo() });
  }

  if (method === 'GET' && path === '/customers') {
    return jsonResponse(getLocalCustomers());
  }

  if (method === 'POST' && path === '/save-customer') {
    const name = String(body.name || '').trim();
    if (!name) return jsonResponse({ error: 'Customer name is required.' }, 400);
    const customers = readJson(CUSTOMERS_KEY, []);
    const customer = {
      id: nextId('customer'),
      name,
      address: body.address || '',
      gst: String(body.gst || '').toUpperCase(),
      phone: body.phone || '',
      state: body.state || '',
      state_code: body.stateCode || '',
      created_at: now,
      updated_at: now,
    };
    customers.push(customer);
    writeJson(CUSTOMERS_KEY, customers);
    return jsonResponse({ message: 'Customer saved', customer }, 201);
  }

  const customerMatch = path.match(/^\/customers\/(\d+)$/);
  if (customerMatch && method === 'PUT') {
    const id = Number(customerMatch[1]);
    const name = String(body.name || '').trim();
    if (!name) return jsonResponse({ error: 'Customer name is required.' }, 400);
    const customers = readJson(CUSTOMERS_KEY, []);
    const index = customers.findIndex(c => Number(c.id) === id);
    if (index === -1) return jsonResponse({ error: 'Customer not found.' }, 404);
    customers[index] = {
      ...customers[index],
      name,
      address: body.address || '',
      gst: String(body.gst || '').toUpperCase(),
      phone: body.phone || '',
      state: body.state || '',
      state_code: body.stateCode || '',
      updated_at: now,
    };
    writeJson(CUSTOMERS_KEY, customers);
    return jsonResponse({ message: 'Customer updated', customer: customers[index] });
  }

  if (customerMatch && method === 'DELETE') {
    const id = Number(customerMatch[1]);
    const customers = readJson(CUSTOMERS_KEY, []).filter(c => Number(c.id) !== id);
    writeJson(CUSTOMERS_KEY, customers);
    return jsonResponse({ message: 'Customer deleted' });
  }

  if (method === 'GET' && path === '/invoices') {
    return jsonResponse(getLocalInvoices().map(formatInvoice));
  }

  const invoiceMatch = path.match(/^\/invoices\/(\d+)$/);
  if (invoiceMatch && method === 'GET') {
    const id = Number(invoiceMatch[1]);
    const invoice = readJson(INVOICES_KEY, []).find(inv => Number(inv.id) === id);
    if (!invoice) return jsonResponse({ error: 'Invoice not found.' }, 404);
    return jsonResponse(formatInvoice(invoice));
  }

  if (invoiceMatch && method === 'DELETE') {
    const id = Number(invoiceMatch[1]);
    const invoices = readJson(INVOICES_KEY, []).filter(inv => Number(inv.id) !== id);
    writeJson(INVOICES_KEY, invoices);
    return jsonResponse({ message: 'Invoice deleted' });
  }

  if (method === 'POST' && path === '/save-invoice') {
    const customerInput = body.customer || {};
    const customerName = String(customerInput.name || '').trim();
    if (!customerName) return jsonResponse({ error: 'Please enter the customer name.' }, 400);

    const rawItems = Array.isArray(body.items) ? body.items : [];
    const validItems = rawItems.filter(item => String(item.description ?? item.desc ?? '').trim());
    if (!validItems.length) return jsonResponse({ error: 'Please add at least one item description.' }, 400);

    const customers = readJson(CUSTOMERS_KEY, []);
    let customerId = customerInput.id ? Number(customerInput.id) : null;
    let existingIndex = customerId ? customers.findIndex(c => Number(c.id) === customerId) : -1;
    if (existingIndex === -1) {
      existingIndex = customers.findIndex(c => String(c.name || '').trim().toLowerCase() === customerName.toLowerCase());
      customerId = existingIndex !== -1 ? customers[existingIndex].id : null;
    }

    if (existingIndex !== -1) {
      customers[existingIndex] = {
        ...customers[existingIndex],
        name: customerInput.name,
        address: customerInput.address || '',
        gst: String(customerInput.gst || '').toUpperCase(),
        state: customerInput.state || '',
        state_code: customerInput.stateCode || '',
        updated_at: now,
      };
    } else {
      customerId = nextId('customer');
      customers.push({
        id: customerId,
        name: customerName,
        address: customerInput.address || '',
        gst: String(customerInput.gst || '').toUpperCase(),
        phone: '',
        state: customerInput.state || '',
        state_code: customerInput.stateCode || '',
        created_at: now,
        updated_at: now,
      });
    }
    writeJson(CUSTOMERS_KEY, customers);

    const invoices = readJson(INVOICES_KEY, []);
    const invoiceNo = Number(body.invoiceNo) || getNextInvoiceNo();
    if (invoices.some(inv => Number(inv.invoice_no) === invoiceNo)) {
      return jsonResponse({ error: `Invoice number ${invoiceNo} already exists.` }, 400);
    }

    const subtotal = validItems.reduce((sum, item) => sum + (Number(item.rate) || 0) * (Number(item.qty) || 0), 0);
    const taxMode = body.taxMode === 'inter' ? 'inter' : 'local';
    const cgst = taxMode === 'local' ? subtotal * 0.09 : 0;
    const sgst = taxMode === 'local' ? subtotal * 0.09 : 0;
    const igst = taxMode === 'inter' ? subtotal * 0.18 : 0;
    const beforeRound = subtotal + cgst + sgst + igst;
    const grandTotal = Math.round(beforeRound);
    const roundOff = grandTotal - beforeRound;
    const invoiceId = nextId('invoice');
    const invoiceDate = body.invoiceDate || now.slice(0, 10);

    const items = validItems.map((item, index) => {
      const rate = Number(item.rate) || 0;
      const qty = Number(item.qty) || 0;
      return {
        id: nextId('item'),
        invoice_id: invoiceId,
        line_no: index + 1,
        description: String(item.description ?? item.desc),
        hsn: item.hsn || '',
        rate,
        qty,
        taxable_amount: rate * qty,
      };
    });

    const invoice = {
      id: invoiceId,
      invoice_no: invoiceNo,
      customer_id: customerId,
      customer_name: customerInput.name,
      customer_address: customerInput.address || '',
      customer_gst: String(customerInput.gst || '').toUpperCase(),
      customer_state: customerInput.state || '',
      customer_state_code: customerInput.stateCode || '',
      payment_terms: body.paymentTerms || 'Advance',
      po_no: body.poNo || '',
      enquiry_date: body.enquiryDate || '',
      invoice_date: invoiceDate,
      vehicle_no: body.vehicleNo || '',
      tax_mode: taxMode,
      subtotal,
      cgst,
      sgst,
      igst,
      round_off: roundOff,
      grand_total: grandTotal,
      created_at: now,
      items,
    };

    invoices.push(invoice);
    writeJson(INVOICES_KEY, invoices);
    return jsonResponse({ message: 'Invoice saved in this browser', invoice: formatInvoice(invoice) }, 201);
  }

  return jsonResponse({ error: `Unsupported route: ${method} ${path}` }, 404);
}

export async function apiRequest(path, options = {}) {
  if (!shouldUseRemoteApi()) {
    setStorageMode('browser');
    return handleLocalRequest(path, options);
  }

  try {
    const response = await fetch(`${API_URL}${path}`, options);
    const headerMode = response.headers?.get?.('X-Storage-Mode');
    const resolvedMode = headerMode === 'postgres' || headerMode === 'sqlite'
      ? headerMode
      : (isLocalHost() ? 'sqlite' : 'postgres');
    setStorageMode(resolvedMode);
    response.storageMode = resolvedMode;
    return response;
  } catch (err) {
    // Only fall back to browser localStorage when running locally without a backend
    // or on GitHub Pages static mode. Never silently fake saves on a cloud deployment.
    if (isLocalHost() || (isGitHubPages() && !process.env.REACT_APP_API_URL)) {
      setStorageMode('browser');
      return handleLocalRequest(path, options);
    }
    throw err;
  }
}
