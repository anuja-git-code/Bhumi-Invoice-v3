import { useEffect, useState } from 'react';
import API_URL from '../config';
import './Management.css';

const blank = { name: '', phone: '', gst: '', address: '', state: 'Maharashtra', stateCode: '27' };

export default function Customers() {
  const [form, setForm] = useState(blank);
  const [customers, setCustomers] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function refresh() {
    try { const response = await fetch(`${API_URL}/customers`); if (!response.ok) throw new Error('Could not load customers'); setCustomers(await response.json()); }
    catch (e) { setError('Cannot connect to the local database. Make sure the backend is running.'); }
  }
  useEffect(() => { refresh(); }, []);

  function change(event) { setForm(current => ({ ...current, [event.target.name]: event.target.name === 'gst' ? event.target.value.toUpperCase() : event.target.value })); }
  function edit(customer) {
    setEditingId(customer.id);
    setForm({ name: customer.name || '', phone: customer.phone || '', gst: customer.gst || '', address: customer.address || '', state: customer.state || '', stateCode: customer.state_code || '' });
    setMessage(''); setError(''); window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function reset() { setForm(blank); setEditingId(null); setMessage(''); setError(''); }

  async function submit(event) {
    event.preventDefault(); if (!form.name.trim()) { setError('Customer name is required.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch(`${API_URL}${editingId ? `/customers/${editingId}` : '/save-customer'}`, {
        method: editingId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form)
      });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Customer could not be saved.');
      setMessage(editingId ? 'Customer details updated.' : 'Customer saved. GSTIN is stored with this customer.'); reset(); await refresh();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function remove(id) {
    if (!window.confirm('Delete this customer? Existing invoices will keep their saved customer details.')) return;
    try { const response = await fetch(`${API_URL}/customers/${id}`, { method: 'DELETE' }); if (!response.ok) throw new Error('Delete failed'); await refresh(); }
    catch (e) { setError(e.message); }
  }

  return <div className="management-page">
    <div className="management-heading"><div><span className="eyebrow">CUSTOMER DIRECTORY</span><h1>Customers</h1><p>Save each customer's GSTIN and address once, then select them on an invoice.</p></div><div className="count-pill">{customers.length} saved</div></div>
    <form className="management-card customer-form" onSubmit={submit}>
      <h2>{editingId ? 'Edit Customer' : 'Add New Customer'}</h2>
      <div className="management-grid">
        <label>Customer / Company Name *<input name="name" value={form.name} onChange={change} placeholder="Enter full customer name" required /></label>
        <label>Phone Number<input name="phone" value={form.phone} onChange={change} placeholder="Mobile number" /></label>
        <label>GSTIN Number<input name="gst" value={form.gst} onChange={change} placeholder="15-digit GSTIN" maxLength={15} /></label>
        <label>Address<input name="address" value={form.address} onChange={change} placeholder="Billing address" /></label>
        <label>State<input name="state" value={form.state} onChange={change} placeholder="State" /></label>
        <label>State Code<input name="stateCode" value={form.stateCode} onChange={change} placeholder="e.g. 27" /></label>
      </div>
      <div className="form-actions"><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Update Customer' : 'Save Customer'}</button>{editingId && <button type="button" className="secondary-button" onClick={reset}>Cancel</button>}</div>
      {message && <div className="inline-success">{message}</div>}{error && <div className="inline-error">{error}</div>}
    </form>
    <section className="management-card">
      <div className="section-heading"><h2>Saved Customers</h2><span>{customers.length} records</span></div>
      {customers.length === 0 ? <div className="empty-state">No customers saved yet. Add your first customer above.</div> : <div className="table-scroll"><table className="management-table"><thead><tr><th>Name</th><th>GSTIN</th><th>Phone</th><th>Address</th><th>State</th><th>Actions</th></tr></thead><tbody>{customers.map(customer => <tr key={customer.id}><td><strong>{customer.name}</strong></td><td>{customer.gst || '—'}</td><td>{customer.phone || '—'}</td><td>{customer.address || '—'}</td><td>{customer.state || '—'} {customer.state_code ? `(${customer.state_code})` : ''}</td><td className="row-actions"><button onClick={() => edit(customer)}>Edit</button><button className="danger-link" onClick={() => remove(customer.id)}>Delete</button></td></tr>)}</tbody></table></div>}
    </section>
  </div>;
}
