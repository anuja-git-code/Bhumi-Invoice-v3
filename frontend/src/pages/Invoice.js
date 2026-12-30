import { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../storage';
import './Invoice.css';

const emptyItem = () => ({ description: '', hsn: '', rate: '', qty: '' });
const today = () => { const date = new Date(); const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000); return local.toISOString().slice(0, 10); };
const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function amountInWords(value) {
  const number = Math.round(Number(value) || 0);
  if (number === 0) return 'Zero Rupees Only';
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const underThousand = n => {
    let out = '';
    if (n >= 100) { out += ones[Math.floor(n / 100)] + ' Hundred '; n %= 100; }
    if (n >= 20) { out += tens[Math.floor(n / 10)] + ' '; n %= 10; }
    if (n > 0) out += ones[n] + ' ';
    return out.trim();
  };
  let n = number; const parts = [];
  const crore = Math.floor(n / 10000000); n %= 10000000;
  const lakh = Math.floor(n / 100000); n %= 100000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(underThousand(crore) + ' Crore');
  if (lakh) parts.push(underThousand(lakh) + ' Lakh');
  if (thousand) parts.push(underThousand(thousand) + ' Thousand');
  if (n) parts.push(underThousand(n));
  return parts.join(' ') + ' Rupees Only';
}

export default function Invoice() {
  const paperRef = useRef(null);
  const [customers, setCustomers] = useState([]);
  const [customer, setCustomer] = useState({ id: '', name: '', address: '', gst: '', state: 'Maharashtra', stateCode: '27' });
  const [items, setItems] = useState([emptyItem()]);
  const [invoiceNo, setInvoiceNo] = useState('848');
  const [invoiceDate, setInvoiceDate] = useState(today());
  const [poNo, setPoNo] = useState('');
  const [enquiryDate, setEnquiryDate] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('Advance');
  const [taxMode, setTaxMode] = useState('local');
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const [savedInvoiceId, setSavedInvoiceId] = useState(null);
  const [error, setError] = useState('');
  const [saveReview, setSaveReview] = useState(null);

  const calculations = useMemo(() => {
    const subtotal = items.reduce((sum, item) => sum + (Number(item.rate) || 0) * (Number(item.qty) || 0), 0);
    const cgst = taxMode === 'local' ? subtotal * 0.09 : 0;
    const sgst = taxMode === 'local' ? subtotal * 0.09 : 0;
    const igst = taxMode === 'inter' ? subtotal * 0.18 : 0;
    const beforeRound = subtotal + cgst + sgst + igst;
    const grand = Math.round(beforeRound);
    return { subtotal, cgst, sgst, igst, roundOff: grand - beforeRound, grand };
  }, [items, taxMode]);

  const markEdited = () => { setSavedMessage(''); setSavedInvoiceId(null); setSaveReview(null); };

  async function loadFormData() {
    try {
      const [customerResponse, invoiceResponse] = await Promise.all([apiRequest('/customers'), apiRequest('/next-invoice')]);
      if (customerResponse.ok) setCustomers(await customerResponse.json());
      if (invoiceResponse.ok) {
        const data = await invoiceResponse.json();
        setInvoiceNo(String(data.invoiceNo || 848));
      }
    } catch (e) {
      setError('Could not load saved billing data.');
    }
  }
  useEffect(() => { loadFormData(); }, []);

  function selectCustomer(event) {
    const selected = customers.find(c => String(c.id) === event.target.value);
    if (!selected) return;
    setCustomer({ id: selected.id, name: selected.name || '', address: selected.address || '', gst: selected.gst || '', state: selected.state || '', stateCode: selected.state_code || '' });
    markEdited();
  }

  function changeCustomer(field, value) {
    setCustomer(current => ({ ...current, [field]: value }));
    markEdited();
  }

  function changeItem(index, field, value) {
    setItems(current => current.map((item, i) => i === index ? { ...item, [field]: value } : item));
    markEdited();
  }

  function addItem() {
    setItems(current => [...current, emptyItem()]);
    markEdited();
    setTimeout(() => {
      const inputs = paperRef.current?.querySelectorAll('.item-description');
      if (inputs?.length) inputs[inputs.length - 1].focus();
    }, 0);
  }

  function removeItem(index) {
    setItems(current => current.length === 1 ? [emptyItem()] : current.filter((_, i) => i !== index));
    markEdited();
  }

  function getSaveReview() {
    const required = [];
    const recommended = [];
    if (!customer.name.trim()) required.push({ label: 'Customer name', field: 'customer-name' });
    if (!invoiceDate) required.push({ label: 'Invoice date', field: 'invoice-date' });

    const enteredItems = items.map((item, index) => ({ item, index })).filter(({ item }) =>
      [item.description, item.hsn, item.rate, item.qty].some(value => String(value ?? '').trim() !== '')
    );
    if (!enteredItems.length) {
      required.push({ label: 'At least one item description', field: 'item-description-0' });
    }
    enteredItems.forEach(({ item, index }) => {
      if (!item.description.trim()) required.push({ label: `Item ${index + 1}: Description`, field: `item-description-${index}` });
      if (item.description.trim() && String(item.rate).trim() === '') required.push({ label: `Item ${index + 1}: Rate`, field: `item-rate-${index}` });
      if (item.description.trim() && String(item.qty).trim() === '') required.push({ label: `Item ${index + 1}: Quantity`, field: `item-qty-${index}` });
      if (item.description.trim() && !item.hsn.trim()) recommended.push({ label: `Item ${index + 1}: HSN code`, field: `item-hsn-${index}` });
    });

    if (!customer.address.trim()) recommended.push({ label: 'Customer address', field: 'customer-address' });
    if (!customer.gst.trim()) recommended.push({ label: 'Customer GSTIN', field: 'customer-gst' });
    if (!customer.state.trim()) recommended.push({ label: 'Customer state', field: 'customer-state' });
    if (!customer.stateCode.trim()) recommended.push({ label: 'State code', field: 'customer-state-code' });
    if (!poNo.trim()) recommended.push({ label: 'PO number', field: 'po-number' });
    if (!enquiryDate) recommended.push({ label: 'Enquiry date', field: 'enquiry-date' });
    if (!vehicleNo.trim()) recommended.push({ label: 'Vehicle number', field: 'vehicle-number' });
    if (!paymentTerms.trim()) recommended.push({ label: 'Payment terms', field: 'payment-terms' });

    return { required, recommended };
  }

  function focusMissingField(field) {
    const input = paperRef.current?.querySelector(`[data-field="${field}"]`);
    input?.focus();
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function saveInvoice(confirmed = false) {
    if (!confirmed) {
      const review = getSaveReview();
      if (review.required.length || review.recommended.length) {
        setSaveReview(review);
        return;
      }
    }
    setSaving(true); setError(''); setSavedMessage(''); setSaveReview(null);
    try {
      const payload = { invoiceNo: Number(invoiceNo), invoiceDate, poNo, enquiryDate, vehicleNo, customer, items, paymentTerms, taxMode };
      const response = await apiRequest('/save-invoice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save invoice.');
      setSavedInvoiceId(data.invoice.id);
      setSavedMessage(
        response.storageMode === 'postgres'
          ? `Invoice ${data.invoice.invoice_no} saved permanently in the cloud PostgreSQL database.`
          : response.storageMode === 'sqlite'
            ? `Invoice ${data.invoice.invoice_no} saved successfully in this computer's SQLite database.`
            : `Invoice ${data.invoice.invoice_no} saved successfully in this browser's local storage.`
      );
      const customerResponse = await apiRequest('/customers');
      if (customerResponse.ok) setCustomers(await customerResponse.json());
    } catch (e) {
      setError(e.message || 'Could not save invoice.');
    } finally { setSaving(false); }
  }

  function startNewInvoice() {
    setCustomer({ id: '', name: '', address: '', gst: '', state: 'Maharashtra', stateCode: '27' });
    setItems([emptyItem()]); setInvoiceDate(today()); setPoNo(''); setEnquiryDate(''); setVehicleNo(''); setPaymentTerms('Advance'); setTaxMode('local');
    setSavedMessage(''); setSavedInvoiceId(null); setError(''); setSaveReview(null);
    apiRequest('/next-invoice').then(r => r.json()).then(data => setInvoiceNo(String(data.invoiceNo || 848))).catch(() => {});
  }

  function printInvoice() {
    if (!customer.name.trim()) { alert('Enter the customer name before printing.'); return; }
    window.print();
  }

  // The company invoice form keeps eight ruled item rows on the printed copy.
  // These extra rows exist only in print and do not affect the editable items or calculations.
  const printEmptyRowCount = Math.max(0, 8 - items.length);

  return (
    <div className="invoice-workspace">
      <div className="invoice-toolbar no-print">
        <div className="toolbar-left"><span className="toolbar-kicker">INVOICE WORKSPACE</span><strong>New Tax Invoice</strong></div>
        <div className="toolbar-actions">
          <button className="action-button add-button" onClick={addItem}>＋ Add Item</button>
          <button className="action-button save-button" onClick={saveInvoice} disabled={saving || Boolean(savedMessage)}>{saving ? 'Saving…' : savedMessage ? '✓ Saved' : '▣ Save Invoice'}</button>
          <button className="action-button print-button" onClick={printInvoice}>▣ Print / Save PDF</button>
          <button className="action-button new-button" onClick={startNewInvoice}>＋ New</button>
        </div>
      </div>
      {savedMessage && <div className="status-message success no-print">✓ {savedMessage} {savedInvoiceId ? <span>(Record ID: {savedInvoiceId})</span> : null}</div>}
      {error && <div className="status-message error no-print">{error}</div>}
      {saveReview && <div className="save-review no-print">
        <div className="save-review-heading"><strong>Before saving, please review these fields</strong><button type="button" onClick={() => setSaveReview(null)} aria-label="Close review">×</button></div>
        {saveReview.required.length > 0 && <div className="review-group required-group"><b>Required — complete these before saving</b><div className="review-fields">{saveReview.required.map((field, index) => <button type="button" key={`required-${index}`} onClick={() => focusMissingField(field.field)}>• {field.label}</button>)}</div></div>}
        {saveReview.recommended.length > 0 && <div className="review-group recommended-group"><b>Recommended — fill these for a more complete invoice</b><div className="review-fields">{saveReview.recommended.map((field, index) => <button type="button" key={`recommended-${index}`} onClick={() => focusMissingField(field.field)}>• {field.label}</button>)}</div></div>}
        <div className="review-actions"><button type="button" className="secondary-button" onClick={() => setSaveReview(null)}>Return and fill fields</button>{saveReview.required.length === 0 && <button type="button" className="primary-button" onClick={() => saveInvoice(true)} disabled={saving}>{saving ? 'Saving…' : 'Save Anyway'}</button>}</div>
        {saveReview.required.length === 0 && <small>Only recommended fields are empty. You can save this invoice now; those blank details will remain empty on this record.</small>}
      </div>}

      <div className={`invoice-paper ${items.length > 8 ? 'many-items' : ''}`} ref={paperRef}>
        <div className="invoice-header">
          <div className="tax-stamp"><strong>TAX INVOICE</strong><span>ISSUE OF INVOICE UNDER GST 2017</span><small>Original for Recipient</small></div>
          <div className="company-heading">
            <div className="company-logo">B</div>
            <div className="company-name">BHUMI POLYMERS</div>
            <div className="company-address">'Shrikant' Shastrinagar, Road No. 6, Islampur, Sangli. 415409</div>
            <div className="company-contact">Ph : 8208460013, 9004007751 &nbsp; | &nbsp; Email : bhumipolymer@gmail.com</div>
          </div>
          <div className="company-gst"><b>GST No :</b> 27BSOPP5866N1ZL</div>
        </div>

        <div className="invoice-section-bar">DETAILS OF RECEIVER (BILLED TO)</div>
        <div className="party-meta-grid">
          <div className="party-details">
            <div className="customer-select no-print"><label>Choose saved customer</label><select value={customer.id || ''} onChange={selectCustomer}><option value="">— Select customer —</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}{c.gst ? ` · ${c.gst}` : ''}</option>)}</select></div>
            <div className="form-line"><label>M/s. / Shri</label><input data-field="customer-name" value={customer.name} onChange={e => changeCustomer('name', e.target.value)} placeholder="Customer name" /></div>
            <div className="form-line"><label>Address</label><input data-field="customer-address" value={customer.address} onChange={e => changeCustomer('address', e.target.value)} placeholder="Address" /></div>
            <div className="form-line two-fields"><label>State</label><input data-field="customer-state" value={customer.state} onChange={e => changeCustomer('state', e.target.value)} placeholder="State" /><label className="state-code-label">State Code :</label><input className="state-code-input" data-field="customer-state-code" value={customer.stateCode} onChange={e => changeCustomer('stateCode', e.target.value)} placeholder="27" /></div>
            <div className="form-line"><label>GSTIN No.</label><input data-field="customer-gst" value={customer.gst} onChange={e => changeCustomer('gst', e.target.value.toUpperCase())} placeholder="ENTER 15-DIGIT GSTIN" maxLength={15} /></div>
          </div>
          <div className="invoice-meta">
            <div className="meta-line"><label>Invoice No. :</label><strong>{invoiceNo}</strong></div>
            <div className="meta-line"><label>PO No. :</label><input data-field="po-number" value={poNo} onChange={e => { setPoNo(e.target.value); markEdited(); }} placeholder="—" /></div>
            <div className="meta-line"><label>Enquiry Date :</label><input type="date" data-field="enquiry-date" value={enquiryDate} onChange={e => { setEnquiryDate(e.target.value); markEdited(); }} /></div>
            <div className="meta-line"><label>Invoice Date :</label><input type="date" data-field="invoice-date" value={invoiceDate} onChange={e => { setInvoiceDate(e.target.value); markEdited(); }} /></div>
            <div className="meta-line"><label>Vehicle No. :</label><input data-field="vehicle-number" value={vehicleNo} onChange={e => { setVehicleNo(e.target.value.toUpperCase()); markEdited(); }} placeholder="—" /></div>
            <div className="meta-line payment-line"><label>Payment Terms :</label><input data-field="payment-terms" value={paymentTerms} onChange={e => { setPaymentTerms(e.target.value); markEdited(); }} placeholder="e.g. Advance / 30 Days" /></div>
          </div>
        </div>

        <div className="tax-mode-row no-print"><label>GST calculation:</label><label><input type="radio" name="taxMode" checked={taxMode === 'local'} onChange={() => { setTaxMode('local'); markEdited(); }} /> Within Maharashtra (CGST 9% + SGST 9%)</label><label><input type="radio" name="taxMode" checked={taxMode === 'inter'} onChange={() => { setTaxMode('inter'); markEdited(); }} /> Other State (IGST 18%)</label></div>

        <table className="items-table">
          <thead><tr><th className="sr-col">Sr.<br />No.</th><th>Description of Goods / Services</th><th className="hsn-col">HSN Code<br />(GST)</th><th className="rate-col">Rate</th><th className="qty-col">Qty.</th><th className="amount-col">Taxable Amount</th><th className="no-word no-print remove-col"> </th></tr></thead>
          <tbody>
            {items.map((item, index) => {
              const amount = (Number(item.rate) || 0) * (Number(item.qty) || 0);
              return <tr key={index}>
                <td className="center">{index + 1}</td>
                <td><input className="item-description" data-field={`item-description-${index}`} aria-label={`Item ${index + 1} description`} value={item.description} onChange={e => changeItem(index, 'description', e.target.value)} placeholder="Item description" /></td>
                <td><input data-field={`item-hsn-${index}`} value={item.hsn} onChange={e => changeItem(index, 'hsn', e.target.value)} placeholder="HSN" /></td>
                <td><input type="number" min="0" step="0.01" data-field={`item-rate-${index}`} value={item.rate} onChange={e => changeItem(index, 'rate', e.target.value)} placeholder="0.00" /></td>
                <td><input type="number" min="0" step="0.01" data-field={`item-qty-${index}`} value={item.qty} onChange={e => changeItem(index, 'qty', e.target.value)} placeholder="0" /></td>
                <td className="amount-cell">{amount ? money(amount) : '—'}</td>
                <td className="no-word no-print remove-cell"><button type="button" title="Remove item" onClick={() => removeItem(index)}>×</button></td>
              </tr>;
            })}
            {Array.from({ length: printEmptyRowCount }, (_, index) => (
              <tr className="print-only-row" key={`print-empty-${index}`} aria-hidden="true">
                <td className="center"></td><td></td><td></td><td></td><td></td><td className="amount-cell"></td>
                <td className="no-word no-print remove-cell"></td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="invoice-bottom-grid">
          <div className="declaration-box">
            <strong>Declaration</strong>
            <p>We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</p>
            <div className="amount-words"><b>Grand Total Rs. (In Words) —</b><span>{amountInWords(calculations.grand)}</span></div>
          </div>
          <div className="totals-box">
            <div><span>Total</span><b>₹ {money(calculations.subtotal)}</b></div>
            <div><span>CGST&nbsp; 9%</span><b>₹ {money(calculations.cgst)}</b></div>
            <div><span>SGST&nbsp; 9%</span><b>₹ {money(calculations.sgst)}</b></div>
            <div><span>IGST&nbsp; 18%</span><b>₹ {money(calculations.igst)}</b></div>
            <div><span>Round off</span><b>₹ {money(calculations.roundOff)}</b></div>
            <div className="grand-total"><strong>Grand Total</strong><strong>₹ {money(calculations.grand)}</strong></div>
          </div>
        </div>

        <div className="bank-sign-grid">
          <div className="bank-details"><strong>Bank Details</strong><div className="bank-rule" />
            <p><b>Bank Name:</b><span>HDFC Bank</span></p><p><b>Branch:</b><span>Uran Islampur</span></p><p><b>A/C No. &amp; Type:</b><span>50200036363595 Current</span></p><p><b>IFSC Code:</b><span>HDFC0002455</span></p>
            <small>Cheque Return Charges 150/- Rs.<br />24% p.a. interest will be charged for delayed payment.<br />All Dispute Subjected to Islampur Jurisdiction.</small>
          </div>
          <div className="customer-sign"><div className="sign-line" />Cust. Sign.</div>
          <div className="authorized-sign"><div className="sign-space" /><b>For, BHUMI POLYMERS</b><span>Authorized Signatory</span></div>
        </div>
        <div className="invoice-footer-note">This is a computer generated invoice.</div>
      </div>
      <div className="print-hint no-print">To create a PDF, click <b>Print / Save PDF</b> and choose <b>Save as PDF</b> in your browser's print destination.</div>
    </div>
  );
}
