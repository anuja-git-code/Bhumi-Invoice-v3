# BHUMI POLYMERS — Local Billing System

This version runs locally on your PC. It uses **SQLite**, a relational database stored as a file. It does not need MongoDB, MongoDB Atlas, Render, Vercel, or a cloud database.

## Included features

- Tax invoice layout based on the supplied BHUMI POLYMERS invoice reference.
- Add Item inserts a new editable line directly below the current last item.
- Customer directory stores each customer's GSTIN, address, state, state code and phone number.
- Selecting a saved customer fills their details into the invoice.
- Payment Terms is editable for every invoice.
- Save Invoice stores the invoice and item rows in the local SQLite database.
- Print / Save PDF opens the browser print dialog. Select **Save as PDF** as the destination to create a PDF file.
- Invoice Ledger exports all saved invoice summaries and line items to an Excel `.xlsx` workbook.
- Invoice Ledger lists invoices stored on this computer.
- GST calculation can be selected as local (CGST 9% + SGST 9%) or inter-state (IGST 18%).

## Requirements

Install Node.js LTS (which includes npm) on Windows. Internet is required only the first time to download npm packages. After package installation, the application and database run locally.

## Run in VS Code

1. Extract `Billing-System-Local.zip`.
2. Open the extracted `Billing-System-Local` folder in VS Code.
3. Open **Terminal → New Terminal**.
4. Start the backend in terminal 1:

   ```bash
   cd backend
   npm install
   npm start
   ```

   Keep this terminal running. You should see `Billing System API running at http://localhost:5000` and `SQLite database connected: ...billing.sqlite`.

5. Open a second terminal using **Terminal → New Terminal**. Start the frontend:

   ```bash
   cd frontend
   npm install
   npm start
   ```

6. Open `http://localhost:3000` in your browser.

## Where your data is saved

The backend automatically creates:

`backend/data/billing.sqlite`

This is the relational SQLite database file. It stores customers, invoices, and invoice line items on this PC. Back up this file periodically. Do not commit the database to a public GitHub repository because it may contain customer information.

## PDF and Excel output

- **Print / Save PDF**: opens your browser's print window. Set the printer/destination to **Save as PDF** to create a PDF file.
- **Export Excel** in Invoice Ledger downloads an `.xlsx` workbook with two sheets: `Invoice Ledger` (one row per saved invoice) and `Invoice Items` (all saved invoice line items).

## Save review

When Save Invoice is clicked, the form lists required fields that must be completed and recommended fields that are blank. Recommended fields can be filled before saving, or the user can explicitly choose **Save Anyway**.

## Important

This project is intended for a single-computer/local setup. The SQLite database lives on the computer running the backend. For multiple PCs to share one live database, the backend and database must be hosted on a shared server or network machine with suitable access controls and backups.

## Moving existing saved records to this updated copy

If invoices were already saved in an older extracted project folder, stop the old backend and copy its `backend/data/billing.sqlite` file into the same `backend/data/` location in this updated project before starting it. This preserves the existing customer and invoice records. If that file is not copied, SQLite will create a new empty database.
