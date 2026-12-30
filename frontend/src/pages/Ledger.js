import { useEffect, useState } from 'react';
import { apiRequest, getStorageMode } from '../storage';
import './Management.css';

const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const displayDate = value => value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN') : '—';

const xmlEscape = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function columnName(number) {
  let name = '';
  let value = number + 1;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function worksheetXml(rows, widths, decimalColumns = []) {
  const lastColumn = columnName(Math.max(0, (rows[0] || []).length - 1));
  const rowXml = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const ref = `${columnName(columnIndex)}${rowIndex + 1}`;
      if (typeof value === 'number' && Number.isFinite(value)) {
        const style = decimalColumns.includes(columnIndex) ? ' s="2"' : '';
        return `<c r="${ref}"${style}><v>${value}</v></c>`;
      }
      const style = rowIndex === 0 ? '1' : '0';
      return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    }).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');
  const cols = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');
  const filter = rows.length > 1 ? `<autoFilter ref="A1:${lastColumn}${rows.length}"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="18"/><cols>${cols}</cols><sheetData>${rowXml}</sheetData>${filter}
    </worksheet>`;
}

function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let index = 0; index < bytes.length; index += 1) {
    crc ^= bytes[index];
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function zipFiles(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  let centralSize = 0;

  files.forEach(file => {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034B50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x0021, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014B50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x0021, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, localOffset, true);
    central.set(name, 46);
    centralParts.push(central);

    localOffset += local.length + data.length;
    centralSize += central.length;
  });

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054B50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, localOffset, true);
  endView.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function exportLedgerExcel(invoices) {
  const invoiceHeaders = [
    'Record ID', 'Invoice No.', 'Invoice Date', 'Customer Name', 'Customer Address', 'GSTIN', 'State', 'State Code',
    'Payment Terms', 'PO No.', 'Enquiry Date', 'Vehicle No.', 'Tax Mode', 'Item Count', 'Taxable Total',
    'CGST', 'SGST', 'IGST', 'Round Off', 'Grand Total', 'Created At',
  ];
  const invoiceRows = [invoiceHeaders];
  const itemHeaders = ['Invoice No.', 'Invoice Date', 'Customer Name', 'Sr. No.', 'Description', 'HSN Code', 'Rate', 'Quantity', 'Taxable Amount'];
  const itemRows = [itemHeaders];

  invoices.forEach(invoice => {
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    invoiceRows.push([
      Number(invoice.id || 0), Number(invoice.invoice_no || 0), String(invoice.invoice_date || ''), String(invoice.customer_name || ''),
      String(invoice.customer_address || ''), String(invoice.customer_gst || ''), String(invoice.customer_state || ''),
      String(invoice.customer_state_code || ''), String(invoice.payment_terms || ''), String(invoice.po_no || ''),
      String(invoice.enquiry_date || ''), String(invoice.vehicle_no || ''), String(invoice.tax_mode || ''), items.length,
      Number(invoice.subtotal || 0), Number(invoice.cgst || 0), Number(invoice.sgst || 0), Number(invoice.igst || 0),
      Number(invoice.round_off || 0), Number(invoice.grand_total || 0), String(invoice.created_at || ''),
    ]);
    items.forEach((item, index) => {
      itemRows.push([
        Number(invoice.invoice_no || 0), String(invoice.invoice_date || ''), String(invoice.customer_name || ''),
        Number(item.line_no || index + 1), String(item.description || ''), String(item.hsn || ''),
        Number(item.rate || 0), Number(item.qty || 0), Number(item.taxable_amount || (Number(item.rate || 0) * Number(item.qty || 0))),
      ]);
    });
  });

  const files = [
    { name: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="Invoice Ledger" sheetId="1" r:id="rId1"/><sheet name="Invoice Items" sheetId="2" r:id="rId2"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF20384D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD8DEE4"/></left><right style="thin"><color rgb="FFD8DEE4"/></right><top style="thin"><color rgb="FFD8DEE4"/></top><bottom style="thin"><color rgb="FFD8DEE4"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
    { name: 'xl/worksheets/sheet1.xml', content: worksheetXml(invoiceRows, [10, 12, 13, 25, 34, 20, 16, 10, 18, 16, 14, 16, 12, 11, 16, 14, 14, 14, 14, 16, 22], [14, 15, 16, 17, 18, 19]) },
    { name: 'xl/worksheets/sheet2.xml', content: worksheetXml(itemRows, [12, 13, 25, 9, 35, 15, 13, 12, 17], [6, 7, 8]) },
  ];

  const blob = zipFiles(files);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Bhumi-Polymers-Invoice-Ledger-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function Ledger() {
  const [invoices, setInvoices] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState(getStorageMode());
  async function refresh() {
    setLoading(true); setError('');
    try {
      const response = await apiRequest('/invoices');
      if (!response.ok) throw new Error('Could not load invoice records.');
      setStorageMode(response.storageMode || getStorageMode());
      setInvoices(await response.json());
    } catch (e) {
      setError('Could not load invoice records.');
    } finally { setLoading(false); }
  }
  useEffect(() => { refresh(); }, []);
  async function remove(invoice) {
    if (!window.confirm(`Delete invoice ${invoice.invoice_no}? This cannot be undone.`)) return;
    try {
      const response = await apiRequest(`/invoices/${invoice.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Delete failed');
      await refresh();
    } catch (e) { setError(e.message); }
  }
  const totalValue = invoices.reduce((sum, invoice) => sum + Number(invoice.grand_total || 0), 0);
  return <div className="management-page">
    <div className="management-heading"><div><span className="eyebrow">SALES RECORDS</span><h1>Invoice Ledger</h1><p>{storageMode === 'postgres' ? 'Invoices saved permanently in the cloud PostgreSQL database (Supabase).' : storageMode === 'sqlite' ? 'Invoices saved in the SQLite database on this computer.' : 'Invoices saved in this browser’s local storage.'}</p></div><div className="count-pill">{invoices.length} invoices</div></div>
    <div className="summary-cards"><div className="summary-card"><span>Total Invoices</span><strong>{invoices.length}</strong></div><div className="summary-card"><span>Total Billed</span><strong>₹ {money(totalValue)}</strong></div><div className="summary-card"><span>Database</span><strong className="database-ok">{storageMode === 'postgres' ? 'PostgreSQL · Cloud' : storageMode === 'sqlite' ? 'SQLite · Local' : 'Browser · Local'}</strong></div></div>
    <section className="management-card">
      <div className="section-heading"><h2>Saved Invoices</h2><div className="ledger-actions"><button className="excel-export-button" onClick={() => exportLedgerExcel(invoices)} disabled={loading || invoices.length === 0}>↓ Export Excel</button><button className="secondary-button" onClick={refresh} disabled={loading}>↻ Refresh</button></div></div>
      {loading ? <div className="empty-state">Loading invoices…</div> : error ? <div className="inline-error">{error}</div> : invoices.length === 0 ? <div className="empty-state">No invoices saved yet. Create an invoice and click Save Invoice.</div> : <div className="table-scroll"><table className="management-table ledger-table"><thead><tr><th>Invoice No.</th><th>Date</th><th>Customer</th><th>GSTIN</th><th>Payment Terms</th><th>Items</th><th>Grand Total</th><th>Action</th></tr></thead><tbody>{invoices.map(invoice => <tr key={invoice.id}><td><strong>{invoice.invoice_no}</strong></td><td>{displayDate(invoice.invoice_date)}</td><td>{invoice.customer_name}<small>{invoice.customer_address}</small></td><td>{invoice.customer_gst || '—'}</td><td>{invoice.payment_terms || '—'}</td><td>{invoice.items?.length || 0}</td><td><strong>₹ {money(invoice.grand_total)}</strong></td><td><button className="danger-link" onClick={() => remove(invoice)}>Delete</button></td></tr>)}</tbody><tfoot><tr><td colSpan="6"><strong>Total</strong></td><td><strong>₹ {money(totalValue)}</strong></td><td /></tr></tfoot></table></div>}
    </section>
  </div>;
}
