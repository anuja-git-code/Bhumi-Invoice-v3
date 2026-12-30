import { useState } from 'react';
import Invoice from './pages/Invoice';
import Customers from './pages/Customers';
import Ledger from './pages/Ledger';
import './App.css';

export default function App() {
  const [activeTab, setActiveTab] = useState('invoice');
  return (
    <div className="app-shell">
      <header className="app-header no-print">
        <div className="brand-mark">B</div>
        <div className="app-brand"><strong>BHUMI POLYMERS</strong><span>Billing &amp; Invoice Management</span></div>
        <nav className="main-nav">
          <button className={activeTab === 'invoice' ? 'nav-button active' : 'nav-button'} onClick={() => setActiveTab('invoice')}>New Invoice</button>
          <button className={activeTab === 'customers' ? 'nav-button active' : 'nav-button'} onClick={() => setActiveTab('customers')}>Customers</button>
          <button className={activeTab === 'ledger' ? 'nav-button active' : 'nav-button'} onClick={() => setActiveTab('ledger')}>Invoice Ledger</button>
        </nav>
      </header>
      <main className="app-main">
        {activeTab === 'invoice' && <Invoice />}
        {activeTab === 'customers' && <Customers />}
        {activeTab === 'ledger' && <Ledger />}
      </main>
      <footer className="app-footer no-print">Local Billing System · SQLite database on this computer</footer>
    </div>
  );
}
