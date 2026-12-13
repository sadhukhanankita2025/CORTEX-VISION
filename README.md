# CORTEX-VISION

**CORTEX-VISION** is an AI-powered Brain Tumor MRI Classification and Explainability System that enables users to upload brain MRI scans, receive tumor classification predictions, and visualize AI decision-making through explainability techniques. The application combines a modern React frontend with a Flask and TensorFlow/Keras backend.

---

#  Features

*  Brain MRI tumor classification using a trained hybrid ResNet50 and EfficientNetB0 model
*  Upload MRI images through an intuitive web interface
*  Fast real-time predictions
*  AI explainability visualization
*  Prediction history
* Secure accounts and private, user-specific prediction reports
*  Fully responsive user interface
*  Modern UI built with React, TypeScript, Vite, and Tailwind CSS

---

#  Tech Stack

## Frontend

* React
* TypeScript
* Vite
* Tailwind CSS

## Backend

* Python
* Flask
* TensorFlow
* Keras
* OpenCV

---

# Project Structure

The tree below lists the maintained application source, configuration, tests, and assets. Local `.env` files contain private settings and are intentionally not listed. Generated dependency folders, build output, and Python bytecode caches are also omitted.

```text
CORTEX-VISION/
├── backend/
│   ├── tests/
│   │   ├── test_auth_reports.py
│   │   └── test_preprocessing.py
│   ├── .env.example
│   ├── __init__.py
│   ├── app.py
│   ├── hybrid_resnet50_efficientnetb0.keras
│   └── requirements.txt
├── public/
│   ├── cortex-logo-clean.png
│   └── cortex-logo-icon.png
├── src/
│   ├── assets/
│   │   ├── cortex-logo-clean.png
│   │   └── cortex-logo-icon.png
│   ├── components/
│   │   ├── Brain3DVisualizer.tsx
│   │   ├── CortexLogoIcon.tsx
│   │   ├── CtaSection.tsx
│   │   ├── Footer.tsx
│   │   ├── Navbar.tsx
│   │   ├── ThemeToggle.tsx
│   │   └── themeContext.tsx
│   ├── data/
│   │   └── mockData.ts
│   ├── pages/
│   │   ├── About.tsx
│   │   ├── AuthPage.tsx
│   │   ├── Contact.tsx
│   │   ├── History.tsx
│   │   ├── Home.tsx
│   │   ├── Prediction.tsx
│   │   └── Report.tsx
│   ├── services/
│   │   ├── api.ts
│   │   ├── healthService.ts
│   │   ├── historyService.ts
│   │   ├── predictionService.ts
│   │   └── reportService.ts
│   ├── App.tsx
│   ├── authContext.tsx
│   ├── index.css
│   ├── main.tsx
│   ├── themeContext.tsx
│   ├── types.ts
│   └── vite-env.d.ts
├── .env.example
├── .gitattributes
├── .gitignore
├── .vscode/
│   └── settings.json
├── analyze_logo.js
├── bun.lock
├── index.html
├── metadata.json
├── package-lock.json
├── package.json
├── process_logo.js
├── README.md
├── transparentize_logo.js
├── tsconfig.json
└── vite.config.ts
```

### What the main areas do

| Path | Purpose |
| --- | --- |
| `backend/app.py` | Flask API, PostgreSQL access, authentication and report endpoints, MRI preprocessing, model loading, prediction, and Grad-CAM generation. |
| `backend/.env.example` | Safe template for backend-only PostgreSQL configuration. Copy it to the ignored `backend/.env` and add the connection URL there; never commit the real `.env`. |
| `backend/requirements.txt` | Python packages required by the Flask API and prediction model. |
| `backend/hybrid_resnet50_efficientnetb0.keras` | Trained Keras model loaded by the backend for brain MRI classification. |
| `backend/tests/` | Backend tests for authentication/report ownership and MRI preprocessing. The auth/report tests require a separate PostgreSQL test database. |
| `public/` | Static files served directly by Vite, including logo images. |
| `src/assets/` | Images imported by frontend modules and processed by the frontend build. |
| `src/components/` | Reusable interface elements such as the navbar, footer, theme toggle, and visualizer. `components/themeContext.tsx` provides the theme context used by `App.tsx`. |
| `src/pages/` | Application screens: home, about, contact, authentication, prediction, history, and report. |
| `src/services/` | Frontend API clients for backend requests, prediction, and report/history access; the current health-status helper still returns mock data. |
| `src/data/mockData.ts` | Sample prediction and notification data used by the interface; it is not the PostgreSQL data store. |
| `src/App.tsx`, `src/main.tsx` | App-level navigation/authentication flow and React application entry point. |
| `src/authContext.tsx`, `src/types.ts`, `src/index.css` | Shared authentication state, TypeScript data contracts, and global styles. |
| `src/themeContext.tsx` | An additional theme-context module; the main app currently imports the provider from `src/components/themeContext.tsx`. |
| `.env.example` | Root environment template for frontend API and optional app-hosting settings. PostgreSQL credentials belong only in the ignored `backend/.env`; never commit real secrets. |
| `package.json`, `package-lock.json`, `bun.lock` | Frontend scripts/dependencies and package-manager lock files. |
| `index.html`, `vite.config.ts`, `tsconfig.json`, `src/vite-env.d.ts` | Vite HTML/build configuration and TypeScript configuration/declarations. |
| `metadata.json`, `.vscode/settings.json`, `.gitattributes`, `.gitignore` | App metadata, editor settings, Git text/binary handling, and ignored local/generated files. |
| `analyze_logo.js`, `process_logo.js`, `transparentize_logo.js` | Utility scripts used for logo inspection, cropping, and background transparency. |

---

#  Getting Started

## 1️⃣ Clone the Repository

```bash
git clone https://github.com/sadhukhanankita2025/CORTEX-VISION.git
cd CORTEX-VISION
```

---

## 2️⃣ Install Frontend Dependencies

```bash
npm install
```

---

## 3️⃣ Start the Frontend

```bash
npm run dev
```

The frontend will be available at:

```text
http://localhost:3000
```

---

## 4️⃣ Setup the Backend

Use Python 3.12 for the Keras model runtime. The model file uses Keras serialization features that are not supported by older installed Keras versions. Install the packages for Python 3.12 once:

Navigate to the backend directory:

```bash
cd backend
```

Install the required Python packages:

```bash
py -3.12 -m pip install -r requirements.txt
```

Start the Flask server:

```bash
python app.py
```

The backend will run at:

```text
http://localhost:5001
```

When `python` points to an older version on Windows, the app automatically restarts itself with Python 3.12. You can use `python app.py` every time. Stop any already-running backend with `Ctrl+C` before restarting; only one backend can use port 5001. From the repository root, `npm run dev:backend` uses the same automatic selection.

## Authentication and reports

Public pages and MRI predictions are available without signing in. Users must sign in to save or open a full report. Signup requires a unique email and a password between 6 and 128 characters. Passwords are stored as Werkzeug scrypt hashes.

The backend uses PostgreSQL for users, sessions, reports, and pending predictions. Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL` to your PostgreSQL connection URL. The URL is read only by Flask and must never be exposed to the frontend or committed. `CORTEX_DATABASE_URL` in the backend process environment overrides `DATABASE_URL`. The database role must be able to read and write the four tables. The backend verifies that the tables exist at startup but does not create or migrate them.

### PostgreSQL database and tables

If the database does not already exist, connect to the PostgreSQL `postgres` database as an administrator and run this once:

```sql
CREATE DATABASE cortex_vision;
```

In pgAdmin, open a Query Tool connected to `cortex_vision` (or in `psql`, connect with `\c cortex_vision`) and create the application tables and indexes:

```sql
CREATE TABLE IF NOT EXISTS public.users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Doctor',
    hospital_name TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_ci
    ON public.users (LOWER(email));

CREATE TABLE IF NOT EXISTS public.auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_sessions_expiry
    ON public.auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS public.reports (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    disease TEXT NOT NULL,
    result TEXT NOT NULL,
    confidence REAL,
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS reports_by_user_date
    ON public.reports (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.pending_predictions (
    id TEXT PRIMARY KEY,
    session_hash TEXT NOT NULL,
    disease TEXT NOT NULL,
    result TEXT NOT NULL,
    confidence REAL,
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS pending_predictions_by_session
    ON public.pending_predictions (session_hash, expires_at);
```

The application-managed tables store:

| Table | Data stored |
| --- | --- |
| `users` | User ID, name, unique email, role, hospital name, account creation time, and a Werkzeug scrypt password hash. Plain-text passwords are never stored. |
| `auth_sessions` | User association, session-token hash, CSRF token, and session expiry. The raw session token is held in an HttpOnly browser cookie, not in this table. |
| `reports` | Saved prediction ID, owning user ID, disease/module, result, confidence, creation time, and report metadata in `payload_json` (JSONB). MRI and heatmap image files are not stored here. |
| `pending_predictions` | Temporary guest prediction result and metadata, associated with a hashed guest-session cookie and expiry. A guest report is moved to `reports` when the guest signs up or signs in. |

The backend currently uses these four tables. Other tables that may already exist in your database, such as `audit_logs`, are not created or populated by this backend. The indexes support case-insensitive email uniqueness, session expiry cleanup, and user-specific report history.

Opaque random session tokens are stored hashed in the database and sent only in an HttpOnly cookie; sessions expire after 12 hours. Authenticated write requests require the CSRF token returned by the authentication API.

Install backend dependencies with `py -3.12 -m pip install -r backend/requirements.txt`, then start the backend from the repository root with `py -3.12 backend/app.py` or `npm run dev:backend`. The app reads `DATABASE_URL` from `backend/.env`; it no longer falls back to SQLite. Existing records in an old SQLite file are not copied automatically.

Configure `CORTEX_ALLOWED_ORIGINS` as a comma-separated list of trusted frontend origins. Local development defaults allow Vite on ports 3000 and 3001.

Set `VITE_API_URL=http://localhost:5001` for local frontend development. For Netlify, set `VITE_API_URL` in the site's build environment to the deployed backend's HTTPS base URL, then trigger a new deploy. On the backend, set `CORTEX_ALLOWED_ORIGINS` to the exact Netlify site origin (and custom domain, if used), `CORTEX_COOKIE_SECURE=true`, and `CORTEX_COOKIE_SAMESITE=None` when the frontend and backend are on different sites. Credentialed CORS must use explicit origins, not `*`. Production builds without a configured HTTPS API URL will show a configuration error instead of silently trying to call localhost.

Authentication and report endpoints:

| Method | Endpoint | Access |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | Public |
| `POST` | `/api/auth/login` | Public |
| `GET` | `/api/auth/me` | Signed-in user |
| `POST` | `/api/auth/logout` | Signed-in user + CSRF |
| `GET` | `/api/reports` | Signed-in user; returns only their reports |
| `POST` | `/api/reports` | Signed-in user + CSRF; owner is assigned by the backend |
| `GET` | `/api/reports/<report-id>` | Signed-in owner only |
| `DELETE` | `/api/reports/<report-id>` | Signed-in owner + CSRF |

The browser's print dialog can save an authorized report as PDF; the backend does not currently generate PDF files or retain uploaded MRI images. The repository currently implements the brain-tumor module only. The report schema recognizes the Alzheimer's and heart-module identifiers so those modules can use the same ownership API when implemented; this change does not add or simulate their prediction models.

Authentication/report integration tests require a separate PostgreSQL test database whose name ends in `_test`. Set `CORTEX_TEST_DATABASE_URL` for the test process; the tests clear tables in that database, so never point it at the app's normal database. Without this variable, those integration tests are skipped.

---

# 🏗️ Build for Production

```bash
npm run build
```

---

# 📦 Backend Requirements

Install all required Python libraries using:

```bash
py -3.12 -m pip install -r backend/requirements.txt
```

---

# 📸 Model

The backend uses the trained **hybrid ResNet50 + EfficientNetB0 Keras model** stored as:

```text
backend/hybrid_resnet50_efficientnetb0.keras
```

The existing PyTorch model file is retained for reference and is not used for inference.

# ⭐ Support

If you found this project useful, consider giving it a ⭐ on GitHub!
