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

#  Project Structure

```text
cortex-vision/
│
├── backend/
│   ├── app.py
│   ├── requirements.txt
│   └── hybrid_resnet50_efficientnetb0.keras
│
├── public/
├── src/
├── package.json
├── vite.config.ts
├── tsconfig.json
└── README.md
```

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

The backend creates `backend/cortex_vision.sqlite3` on first run, with `users`, `auth_sessions`, and `reports` tables. Set `CORTEX_DATABASE_PATH` to use a different persistent SQLite file. Opaque random session tokens are stored hashed in the database and sent only in an HttpOnly cookie; sessions expire after 12 hours. Authenticated write requests require the CSRF token returned by the authentication API.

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
