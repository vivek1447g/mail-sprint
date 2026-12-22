# MailSprint — One-Click Job Application Auto-Mailer

A mobile-first full-stack web application (**React + Vite + TypeScript + Node.js + Express.js + MongoDB**) built for sending personalized job application emails to multiple recruiters in **one click**, specifically tuned for **6.3-inch phones** as well as desktop.

## Features

- **One-Click Multi-Mail Send (`Send` tab)**
  - Sends **individual personalized emails** (recruiters never see each other via CC/BCC).
  - Smart email extractor accepts messy pastes (`hr@co.com, talent@startup.io`, newlines, or `"Name <email@co.com>"`).
  - Tap any recipient chip to personalize `{{name}}`, `{{company}}`, `{{role}}`, or `{{customNote}}`.
  - Auto-attaches your default **Resume PDF / DOCX**.
  - Live **Dry-Run Test Mode** so you can safely test campaigns before entering SMTP credentials.
  - Real-time delivery progress bar with per-recipient status and **Retry Failed**.
  - Big thumb-friendly sticky **Send** button positioned above the bottom navigation bar on mobile.
- **Predefined Templates (`Templates` tab)**
  - Auto-seeds 6 recruiter-ready templates on first run:
    - *Full-Stack Developer*, *Backend Developer (Node.js)*, *Frontend Developer (React / TS)*, *SDE Intern / Fresher*, *Cold Outreach / Referral*, and *Application Follow-Up*.
  - Create, edit, duplicate, delete, set default, or restore predefined templates.
  - Supports dynamic placeholders: `{{name}}`, `{{company}}`, `{{role}}`, `{{senderName}}`, `{{phone}}`, `{{linkedin}}`, `{{github}}`, `{{portfolio}}`, `{{customNote}}`.
- **Contacts & Lists (`Contacts` tab)**
  - Save recruiter emails with group tags (`Startups`, `MNC`, `Referrals`, etc.).
  - Bulk paste or import via **CSV** (`email,name,company,role,group`).
  - Multi-select checkboxes + one-tap **Send Email** button.
- **Send History (`History` tab)**
  - Track delivered, dry-run, and failed emails per batch.
  - Expand any batch to inspect errors, **Retry Failed**, or **Reuse List**.
- **Settings (`Settings` tab)**
  - Applicant profile (auto-fills your name, phone, portfolio, GitHub, LinkedIn).
  - Upload & manage multiple Resume PDFs/DOCX (max 5 MB each).
  - Gmail / Outlook / Custom SMTP config with **AES-256-GCM encrypted password storage** and **Send Test Email**.
  - Configurable throttle delay between emails to help avoid spam filters.

## Project Structure

```
Auto_Mailer/
├── backend/       # Express.js + Mongoose + Nodemailer + Multer API (port 5000)
├── frontend/      # React + Vite + TypeScript + Tailwind v4 UI (port 5173)
└── package.json   # Root scripts to run both servers together
```

## Quick Start

1. Make sure **MongoDB** is running locally (default: `mongodb://127.0.0.1:27017/auto_mailer`).
2. Start both the backend and frontend from the root folder:
   ```bash
   npm run dev
   ```
3. Open **http://localhost:5173** on your computer — or open the **Network URL** shown by Vite (e.g. `http://192.168.x.x:5173`) directly on your **6.3-inch phone** over the same Wi-Fi! Because Vite proxies `/api` to the backend, no CORS or IP tweaks are needed.

### Production Build

```bash
npm run build
npm start
```
When built, Express serves the compiled frontend directly from `frontend/dist` at **http://localhost:5000**.

## Gmail App Password Setup (for Live Sending)

1. Turn on **2-Step Verification** on your Google Account.
2. Go to **Google Account → Security → App passwords**.
3. Create an app password (e.g., named `MailSprint`) and copy the 16-character code.
4. Open the **Settings** tab in MailSprint, select **Gmail**, enter your Gmail address + the 16-character App Password, tap **Save All Settings**, and tap **Send Test**.
5. Switch the top toggle on **Send** from **Dry-Run Test** to **Live Send**.
