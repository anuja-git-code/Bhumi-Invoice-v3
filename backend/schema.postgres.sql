-- Run this once in the Supabase SQL Editor (Project -> SQL Editor -> New query)
-- Creates the relational tables used by Bhumi Polymers Billing System.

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
