<div align="center">

<img width="140" height="140" alt="PhysioConnect logo" src="src/assets/PhysioLogo.png" />

# 🩺 PhysioConnect

### Verified Home-Visit Physiotherapy Marketplace

**Connect patients with credential-verified physiotherapists — discover on a map, share reports privately, approve transparent quotations, and book care at home.**

[🌐 View in AI Studio](https://ai.studio/apps/f9a05e81-6785-4378-aefa-2c1105519546) · [📡 Live API Docs](/api/v1/openapi.json) · [❤️ Health Check](/api/v1/health)

| ⚛️ Frontend | 🧩 Backend | 🗄️ Database | 🎨 Styling | ✅ CI |
| :---: | :---: | :---: | :---: | :---: |
| React 19 + Vite 8 | Express 4 + TypeScript | SQLite / PostgreSQL | Tailwind CSS 4 | GitHub Actions |

</div>

---

## 📋 Table of Contents

- [✨ What It Does](#-what-it-does)
- [👥 Roles & Journeys](#-roles--journeys)
- [🗺️ Interactive Discovery & Google Maps](#-interactive-discovery--google-maps)
- [🏗️ Architecture](#-architecture)
- [🚀 Quick Start](#-quick-start)
- [⚙️ Environment Variables](#-environment-variables)
- [🧰 Scripts](#-scripts)
- [📡 API Overview](#-api-overview)
- [🔐 Security & Privacy](#-security--privacy)
- [🎨 UI & Interaction Polish](#-ui--interaction-polish)
- [🧪 Testing & CI](#-testing--ci)
- [🐳 Deployment](#-deployment)
- [🛠️ Troubleshooting](#-troubleshooting)

---

## ✨ What It Does

PhysioConnect is a full-stack home-care marketplace serving **Bengaluru, Mumbai & Delhi NCR**, built around trust and transparency:

| Feature | Description |
| --- | --- |
| 🔎 **Local Discovery** | Find verified clinicians by locality, city or PIN, filter by specialization, radius, rating, availability and fees |
| 🗺️ **Visual Map** | Interactive Google Map with radius ring, approximate clinician pins, zoom/pan, and directions — with an SVG schematic fallback |
| 🛡️ **Credential Verification** | Physiotherapists upload license/certification documents; admins review and approve before they appear publicly |
| 📄 **Private Document Sharing** | Patients attach medical reports to a visit request; files are served via short-lived signed URLs |
| 💰 **Itemized Quotations** | Physiotherapists review requests and send transparent quotes; patients accept or reject before any booking |
| 📅 **Booking Lifecycle** | Start, complete, cancel, reschedule with counter-proposals, and leave reviews |
| 🔔 **Notifications** | In-app notifications for requests, quotations, bookings, complaints and admin actions |
| ⭐ **Reviews & Moderation** | Patient reviews, complaint filing, admin moderation and an immutable audit log |

---

## 👥 Roles & Journeys

### 🧑‍🦰 Patient
1. 📝 Register with email/password or 🔗 Google Sign-In and verify email.
2. 🏠 Manage profile and saved visit addresses.
3. 🔎 Search the discovery map and open a clinician's public profile.
4. 📤 Send a home-visit request with symptoms, preferred slot and medical documents.
5. 💬 Answer follow-up questions from the physiotherapist.
6. ✅ Review and accept an itemized quotation → booking confirmed.
7. ⭐ Rate the completed visit or 📢 raise a complaint.

### 🩺 Physiotherapist
1. 📝 Register and upload credentials for admin verification.
2. 🧾 Complete profile, specializations, service areas and available slots.
3. 📥 Review incoming visit requests and request extra information when needed.
4. 💵 Send itemized quotations and manage responses.
5. 📅 Track bookings, start/complete sessions and handle reschedule proposals.

### 🛡️ Administrator
1. 🔑 Bootstrap the admin account with `ADMIN_BOOTSTRAP_PASSCODE`.
2. ✅ Approve or reject physiotherapist credentials (with signed document previews).
3. 👥 Manage users, specializations, bookings, complaints and reviews.
4. 📊 Monitor platform statistics and audit logs.

---

## 🗺️ Interactive Discovery & Google Maps

The discovery experience (`src/pages/DiscoveryPage.tsx` + `src/components/DiscoveryMap.tsx`) layers a live Google Map on top of the privacy-preserving backend:

- 🧭 **Places Autocomplete** on the location input and **Geocoder** resolution for manual searches.
- 📍 **Search-center marker**, translucent **radius circle**, and clickable clinician pins showing approximate distance in km.
- 💬 **Info window** with clinician name, locality, distance, rating and a *View & Request* action.
- 🔍 Custom zoom in/out/reset controls, `fitBounds` framing, and a **Directions** link.
- 🔒 Only **approximate coordinates** (rounded to 2 decimals in `server/routes.ts`) ever reach the browser; exact residential addresses stay private.
- 🔄 **Graceful fallback:** if `VITE_GOOGLE_MAPS_API_KEY` is missing or the Google project cannot serve Maps/Places/Geocoding, the app automatically keeps the built-in SVG schematic map and local locality geocoder (`server/geo.ts`).

> ⚠️ **Billing required for live Google Maps:** the Maps JS API, Geocoding and Places APIs return `REQUEST_DENIED` until billing is enabled on the Google Cloud project at [console.cloud.google.com/project/_/billing/enable](https://console.cloud.google.com/project/_/billing/enable). `src/lib/googleMaps.ts` probes the key on load and falls back safely until billing is active.

---

## 🏗️ Architecture

```mermaid
flowchart LR
  UI["⚛️ React SPA<br/>Vite + Tailwind"] -->|"REST /api/v1"| API["🧩 Express API<br/>TypeScript"]
  API --> DB[("🗄️ SQLite / PostgreSQL")]
  API --> FS["📁 Local storage<br/>signed uploads"]
  UI -->|"Maps JS + Places"| GCP["🗺️ Google Maps"]
  API -->|"OAuth token verify"| GOOG["🔐 Google Identity"]
  API -->|"Optional"| SMTP["📧 SMTP / 📲 SMS"]
```

| Layer | Key Files |
| --- | --- |
| ⚛️ App shell & routing | `src/App.tsx`, `src/components/Navbar.tsx` |
| 📄 Pages | `src/pages/LandingPage.tsx`, `DiscoveryPage.tsx`, `PatientDashboard.tsx`, `PhysioDashboard.tsx`, `AdminDashboard.tsx`, `AuthPages.tsx`, `PhysioPublicProfilePage.tsx` |
| 🧩 Components | `src/components/DiscoveryMap.tsx`, `RequestVisitModal.tsx`, `StatusText.tsx`, `GoogleSignInButton.tsx` |
| 🗺️ Maps integration | `src/lib/googleMaps.ts` |
| 🧠 Context & types | `src/context/AuthContext.tsx`, `src/types.ts` |
| 🚪 Server entry | `server.ts` (Vite middleware in dev, static `dist/` in production) |
| 🛣️ API routers | `server/routes.ts`, `server/adminRoutes.ts` |
| 🔐 Security & data | `server/security.ts`, `server/db.ts`, `server/migrations.ts`, `server/geo.ts`, `server/observability.ts` |
| 🎨 Styling | `src/index.css` (Tailwind 4 + global button states) |

---

## 🚀 Quick Start

**Prerequisites:** Node.js 22+ and npm.

```bash
# 1️⃣ Install dependencies
npm install

# 2️⃣ Configure environment
cp .env.example .env
#    Set JWT_SECRET (min 16 chars for production) and ADMIN_BOOTSTRAP_PASSCODE.
#    Optionally set VITE_GOOGLE_MAPS_API_KEY and Google OAuth credentials.

# 3️⃣ Run the app (API + React dev server on one port)
npm run dev
```

Open **http://localhost:3000** 🎉

> 💡 By default SQLite is created at `data/physioconnect.db` and migrations in `server/migrations.ts` are applied automatically on startup. No external database is needed to get started.

---

## ⚙️ Environment Variables

Copy `.env.example` → `.env` (or `.env.local`). Variables prefixed with `VITE_` are exposed to the browser; all others stay server-side.

| Variable | Required | Description |
| --- | --- | --- |
| `DB_DRIVER` | No | `sqlite` (default) or `postgres` |
| `SQLITE_PATH` | No | Override default `data/physioconnect.db` |
| `DATABASE_URL` | 🟡 Postgres only | `postgresql://user:pass@host:5432/physioconnect` |
| `DB_POOL_MAX` | No | Postgres pool size, default `10` |
| `JWT_SECRET` | 🟡 Production | HMAC JWT signing secret, **min 16 chars** |
| `ADMIN_BOOTSTRAP_PASSCODE` | No | Passcode to claim/bootstrap the admin workspace |
| `APP_URL` | No | Public URL where the app is hosted |
| `CORS_ORIGINS` | No | Comma-separated browser origins allowed to call the API |
| `GOOGLE_CLIENT_ID` | No | OAuth 2.0 Web client ID for server-side Google ID token verification |
| `VITE_GOOGLE_CLIENT_ID` | No | Same Web client ID for the browser sign-in widget |
| `VITE_GOOGLE_MAPS_API_KEY` | No | Browser Maps key for live Google Maps, Places & Geocoding (requires Cloud billing) |
| `GEMINI_API_KEY` | No | Optional server-side Gemini capability key |
| `SMS_WEBHOOK_URL` | No | Optional SMS provider webhook |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | No | Optional outbound email notifications |

**🔗 Google Sign-In setup:** create an OAuth 2.0 Web client ID in Google Cloud, set both `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID`, and authorize `http://localhost:3000` as a JavaScript origin. Without them the sign-in button is disabled and `POST /api/v1/auth/google` returns `503`. New Google users are created as patients; existing accounts are linked only when Google confirms a verified email.

---

## 🧰 Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Express API + Vite dev server on port `3000` |
| `npm run build` | Build the production client into `dist/` |
| `npm start` | Serve the built app + API in production mode |
| `npm run lint` | TypeScript typecheck (`tsc --noEmit`) |
| `npm test` | End-to-end API workflow & security suite |
| `npm run preview` | Preview the built Vite client |
| `npm run clean` | Remove `dist/` and generated `server.js` |

---

## 📡 API Overview

All endpoints are under `/api/v1`. Machine-readable OpenAPI docs are served at **http://localhost:3000/api/v1/openapi.json**.

| Group | Endpoints |
| --- | --- |
| 🩺 Health & catalog | `GET /health`, `GET /openapi.json`, `GET /categories`, `GET /geo/lookup`, `GET /public/avatars/:key` |
| 🔐 Auth | `/auth/register/patient`, `/auth/register/physiotherapist`, `/auth/login`, `/auth/google`, `/auth/refresh`, `/auth/logout`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/me` |
| 🔎 Discovery | `GET /physiotherapists/nearby`, `GET /physiotherapists/:id` |
| 🧑‍🦰 Patient | `/patient/profile`, `/patient/addresses`, `/documents`, `/requests` |
| 🩺 Physiotherapist | `/physio/profile`, `/physio/service-areas`, `/physio/slots` |
| 💼 Workflow | `/requests/:id/*`, `/quotations/:id/*`, `/bookings/:id/*`, `/complaints`, `/notifications` |
| 🛡️ Admin (`/api/v1/admin`) | `/bootstrap-status`, `/bootstrap`, `/metrics`, `/stats`, `/users`, `/physios/pending`, `/physios/:id/verify`, `/categories`, `/bookings`, `/complaints`, `/reviews`, `/audit-logs` |

---

## 🔐 Security & Privacy

- 🔒 **Salted `scrypt` password hashing** and HMAC-signed JWT access tokens with hashed refresh tokens.
- 🧾 **Role-based access control** (`patient`, `physiotherapist`, `admin`) enforced server-side on every protected route.
- 🚦 **Rate limiting** on authentication and admin bootstrap endpoints.
- 🛡️ **Security headers** (`helmet`-style middleware) and configurable **CORS policy** in `server/security.ts`.
- 📁 **Signed upload URLs** for medical documents and verification credentials; files are never publicly listed.
- 📍 **Location privacy:** only approximate coordinates (2-decimal rounding) are returned to discovery clients — exact home addresses are never exposed.
- 📜 **Structured JSON logging** with request IDs (`server/observability.ts`) and graceful SIGTERM/SIGINT shutdown.
- ✅ **Production secret assertions:** `JWT_SECRET` (min 16 chars) required when `NODE_ENV=production`.

---

## 🎨 UI & Interaction Polish

- ⚛️ React 19 with Vite 8, Tailwind CSS 4, `lucide-react` icons and `motion` transitions.
- 🖱️ Global button interaction effects in `src/index.css`: smooth hover lift + elevation shadows, active press (`scale`/inset shadow), keyboard focus rings, disabled states and `@media (prefers-reduced-motion: reduce)` support.
- 📱 Responsive layouts: sticky navbar with mobile drawer, split/list/map discovery views, and role-specific dashboards.
- ♿ Accessibility: skip-to-content link, semantic focus outlines and ARIA labels on icon controls.

---

## 🧪 Testing & CI

```bash
npm run lint   # TypeScript typecheck
npm test       # 4 end-to-end workflow & security tests
npm run build  # Production bundle
```

`.github/workflows/ci.yml` runs `npm ci`, `npm run lint`, `npm test` and `npm run build` on pushes and PRs to `main`.

---

## 🐳 Deployment

- **Local production:** `npm run build && npm start` serves `dist/` and the API from Express on `PORT` (default `3000`).
- **Container:** `deploy/docker-compose.yml` defines a `physioconnect` service mapping port `3000:3000` with persistent `physioconnect_data` and `physioconnect_storage` volumes. It references `deploy/Dockerfile` — add that Dockerfile before running `docker compose up`.
- **Database:** set `DB_DRIVER=postgres` and `DATABASE_URL` for PostgreSQL; schema migrations run on startup for both SQLite and Postgres.

---

## 🛠️ Troubleshooting

| Symptom | Fix |
| --- | --- |
| 🗺️ "Schematic view" badge instead of live Google Map | Enable billing on the Google Cloud project for `VITE_GOOGLE_MAPS_API_KEY`, and enable Maps JavaScript API, Places API and Geocoding API |
| 🔐 `POST /api/v1/auth/google` returns `503` | Set both `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID` and authorize `http://localhost:3000` as a JS origin |
| 🚫 Server refuses to start in production | Set `JWT_SECRET` (at least 16 characters) before running `npm start` |
| 🗄️ Want a fresh SQLite database | Delete `data/physioconnect.db`; migrations recreate it on next startup |
| 📦 Port `3000` already in use | Set `PORT=3001` in `.env` and restart |

---

<div align="center">

**Built with care for safer, transparent home physiotherapy.** 🩺✨

</div>
