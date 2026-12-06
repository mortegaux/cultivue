<div align="center">

<img src="public/favicon.svg" alt="CultiVue logo" width="72" height="72">

# CultiVue

**A powerful, self-hosted garden and hydroponics management platform.**

[![Node.js Version](https://img.shields.io/badge/node-%3E%3D20.0.0-059669.svg?style=flat-square)](https://nodejs.org/)
[![Database](https://img.shields.io/badge/database-SQLite_(better--sqlite3)-10b981.svg?style=flat-square)](https://sqlite.org/)
[![Docker](https://img.shields.io/badge/docker-ready-475569.svg?style=flat-square)](https://www.docker.com/)
[![Accessibility](https://img.shields.io/badge/accessibility-WCAG_2.1_AA-059669.svg?style=flat-square)](https://www.w3.org/WAI/standards-guidelines/wcag/)
[![License](https://img.shields.io/badge/license-MIT-64748b.svg?style=flat-square)](LICENSE)

*Track hydroponics, aquaponics, soil beds, containers, and houseplants in one centralized, responsive, privacy-respecting dashboard.*

![CultiVue Dashboard](docs/screenshots/01-dashboard.png)

</div>

## 📖 Table of Contents

- [Overview](#-overview)
- [Key Features](#-key-features)
- [Visual Tour](#-visual-tour)
- [Quick Start](#-quick-start)
  - [Docker Compose (Recommended)](#docker-compose-recommended)
  - [Bare Metal Installation](#bare-metal-installation)
- [Configuration](#-configuration)
- [Sensor & Device Integration](#-sensor--device-integration)
- [Webhook System](#-webhook-system)
- [Architecture & Tech Stack](#-architecture--tech-stack)
- [Testing](#-testing)
- [API Documentation](#-api-documentation)
- [License](#-license)

---

## 🌿 Overview

**CultiVue** is an open-source, self-hosted web application engineered for growers of all disciplines. Whether you run a Deep Water Culture (DWC) lettuce raft, an aquaponics setup with tilapia, raised backyard soil beds, or an indoor jungle of houseplants, CultiVue provides the specialized tracking, environmental metrics, and scheduling required to keep your plants thriving.

Built with a fast, zero-build vanilla JavaScript frontend and an efficient Node.js/SQLite backend, CultiVue runs seamlessly on lightweight hardware like Raspberry Pis, NAS units, home servers, and VPS instances.

---

## ✨ Key Features

### 🪴 Multi-Method Garden Management
- **15+ Specialized Garden Subtypes** grouped across 4 primary categories:
  - **Hydroponics:** Deep Water Culture (DWC), Nutrient Film Technique (NFT), Kratky, Ebb & Flow, Aeroponics, Drip Systems.
  - **Aquaponics:** Media Bed, Deep Water Culture, Nutrient Film Technique with aquatic biological tracking.
  - **Soil & Outdoor:** In-ground beds, raised garden beds, hügelkultur, square-foot gardens.
  - **Indoor & Container:** Container pots, grow tents, green walls, and windowsill gardens.
- **Dynamic Metrics per Garden:** Track relevant environmental telemetry: pH, EC/PPM, water temperature, dissolved oxygen, ammonia (NH₃), nitrite (NO₂), nitrate (NO₃), soil moisture, and humidity.
- **Collapsible Category Accordions:** Organize dozens of active gardens with bulk category controls.

### 🍅 Adaptive Plant Lifecycle Tracking
- **Growth Stage Pipelines:** Monitor plants from seed to harvest (Germination → Seedling → Vegetative → Flowering → Fruiting → Harvested).
- **Dedicated Houseplant Mode:** Seamless lifecycle pipeline (`Acquired` → `Acclimating` → `Established` → `Thriving`) that adapts forms to hide unnecessary agricultural, sensor, and seed fields.
- **Harvest Logging:** Record yield weights, counts, quality ratings, and historical notes.
- **Seed Vault Inventory:** Track seed varieties, seed company, lot numbers, harvest days, germination rates, and seed age.

### 📅 Smart Planting Calendar
- **USDA Hardiness Zones:** Dynamic indoor sowing, outdoor sowing, transplanting, and harvest schedules tailored to your climate.
- **One-Click Plant Sowing:** Convert any calendar recommendation into an active plant entry with pre-populated stage dates with a single click.

### ⏰ Advanced Task Automation & Recurrence
- **Flexible Recurring Schedules:** Fixed intervals (e.g., every 3 days), specific days of the week, or multiple times per day (e.g., morning and evening nutrient checks).
- **Automated Termination Conditions:** Automatically complete or disable recurring routines by date, target run count, or garden state (e.g., when a garden is emptied or completely harvested).
- **Cross-Garden Views:** Consolidated task lists with priority markers, overdue badges, and filtering.
- **Task Due Notices:** A background scheduler flags routines that are due so they surface on the dashboard and in webhook dispatches.

### 📡 IoT Hardware, Sensors & Webhooks
- **Devices & Sensors Page:** Register ESP32, Arduino, Raspberry Pi, or commercial sensor nodes with live online/offline status based on telemetry heartbeats.
- **Dedicated API Keys:** Generate revokeable, SHA-256-hashed keys per device; plaintext shown once at creation.
- **Direct Sensor Ingestion:** High-throughput JSON ingestion endpoints with configurable rate limits.
- **Telemetry Charts:** Sensor series overlay directly on the Logs page with automatic downsampling for long ranges.
- **Configurable Retention:** Sensor history is purged automatically (`sensor_retention_days`, default 90; set to 0 to keep forever).
- **Webhook Dispatch:** Push real-time events (`sensor_reading`, `metric_alert`, `task_due`, `harvest`) to Home Assistant, Discord, Telegram, or custom endpoints with HMAC-SHA256 signature verification and SSRF-guarded URL validation.

### 🎨 Modern Responsive UI & Accessibility
- **Blazing Fast SPA:** Sub-second loads with vanilla JavaScript and CSS custom properties; zero heavy client-side frameworks.
- **Mobile-First Experience:** Bottom navigation bar, swipeable sheets, and adaptive drawers optimized for mobile phones and tablets.
- **Dark Mode & Accent Themes:** Accessible dark theme with six accent choices (Emerald, Blue, Purple, Rose, Amber, Teal) plus a custom color picker.
- **Installable PWA:** Web app manifest, maskable icons, and touch icons for home-screen installs.
- **WCAG 2.1 AA Compliant:** Comprehensive keyboard navigation, focus trapping, screen-reader landmarks, and high contrast ratios.

### 🔒 Enterprise-Grade Security
- Multi-user authentication powered by **Better Auth** with secure password hashing and session management.
- Granular user administration, audit logging, and account lockout protections.
- Hardened with Helmet CSP headers, CSRF guards, secure cookie flags, rate limiting, and strict input validation.

---

## 📸 Visual Tour

<details>
<summary><strong>Click to expand screenshots</strong></summary>

<br />

| Dashboard Overview | Multi-Garden Management |
| :---: | :---: |
| ![Dashboard](docs/screenshots/01-dashboard.png)<br />*Garden health indicators, alerts & upcoming tasks* | ![Gardens](docs/screenshots/02-gardens.png)<br />*Categorized garden view with accordion panels* |

| Detailed Hydroponics View | Active Plant Inventory |
| :---: | :---: |
| ![Garden Detail](docs/screenshots/03-garden-detail.png)<br />*DWC Lettuce Raft with telemetry, plants & tasks* | ![Plants](docs/screenshots/04-plants.png)<br />*Plant inventory grouped by active growth stages* |

| Plant Detail Drawer | Task Management |
| :---: | :---: |
| ![Plant Detail](docs/screenshots/05-plant-detail.png)<br />*Slide-over profile with lifecycle & history* | ![Tasks](docs/screenshots/06-tasks.png)<br />*Prioritized task queue with recurrence rules & overdue badges* |

| Mobile Navigation | Accessible Dark Mode |
| :---: | :---: |
| ![Mobile View](docs/screenshots/07-dashboard-mobile.png)<br />*Bottom navigation and bottom-sheet controls* | ![Dark Mode](docs/screenshots/08-dashboard-dark.png)<br />*Accessible dark theme with WCAG contrast* |

| Adaptive Plant Creation Form | |
| :---: | :---: |
| ![Houseplant Form](docs/screenshots/09-houseplant-form.png)<br />*Form automatically adapts inputs based on plant category* | |

| IoT Device Registry | Sensor Telemetry Charts |
| :---: | :---: |
| ![Devices](docs/screenshots/10-devices.png)<br />*Devices & sensors page with live online status and API keys* | ![Logs Chart](docs/screenshots/11-logs-chart.png)<br />*Sensor series overlaid on garden logs with range controls* |

</details>

---

## 🚀 Quick Start

### Docker Compose (Recommended)

The repository ships with a hardened `Dockerfile` and `docker-compose.yml`:

```yaml
services:
  cultivue:
    build: .
    ports:
      - "8778:3000"
    environment:
      - NODE_ENV=production
    volumes:
      - cultivue-data:/app/data
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    restart: unless-stopped

volumes:
  cultivue-data:
```

1. Clone the repository and start the stack:
   ```bash
   git clone https://github.com/mortegaux/cultivue.git
   cd cultivue
   docker compose up -d --build
   ```

2. Open your browser and navigate to:
   ```
   http://localhost:8778
   ```
   The first-time Out-of-Box-Experience (OOBE) setup wizard will guide you through creating your initial administrator account.

---

### Bare Metal Installation

Requirements: **Node.js 20+** and **npm**.

1. **Clone the repository:**
   ```bash
   git clone https://github.com/mortegaux/cultivue.git
   cd cultivue
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Start the application:**
   ```bash
   npm start
   ```

4. Access CultiVue at `http://localhost:3000`.

---

## ⚙️ Configuration

CultiVue can be configured via environment variables or a `.env` file:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Port for the HTTP Express server. |
| `DB_PATH` | `data/cultivue.db` | Relative or absolute path to the SQLite database file. |
| `NODE_ENV` | `development` | Setting to `production` enables secure cookies, strict CSP, and optimized logging. |
| `BETTER_AUTH_SECRET` | *(dev fallback)* | Secret key used by Better Auth for signing sessions. Always set a unique 32+ character value in production. |
| `BETTER_AUTH_URL` | `http://localhost:3000` | Base URL for Better Auth routing. |
| `COOKIE_SECURE` | *(unset)* | Set to `true` to mark session cookies as Secure-only (required behind HTTPS). |

In-app settings (theme, accent color, default units, timezone, USDA zone, sensor retention) are managed under **Settings**.

---

## 📡 Sensor & Device Integration

CultiVue allows microcontrollers and environmental monitors (e.g., ESPHome, Tasmota, custom microcontrollers) to push sensor readings directly over HTTP. Ready-made firmware templates for ESP32 (Arduino) and ESPHome live in [`docs/firmware/`](docs/firmware/).

### Ingestion Request Example

1. Open the **Devices** page and register your sensor node.
2. Generate an API key for the device (copy it immediately; it is shown only once).
3. Submit sensor readings via `POST /api/sensor/readings`:

```bash
curl -X POST http://localhost:8778/api/sensor/readings \
  -H "Content-Type: application/json" \
  -H "x-api-key: ***" \
  -d '{
    "readings": [
      { "metric_id": "ph", "value": 6.1, "recorded_at": "2026-12-05T14:30:00Z" },
      { "metric_id": "ppm", "value": 1050 },
      { "metric_id": "water_temp", "value": 68.5 }
    ]
  }'
```

The response reports how many readings were accepted. `recorded_at` is optional and defaults to server time.

*Default rate limit:* **100 requests / minute** per device key. Devices are marked offline automatically when telemetry stops arriving.

---

## 🪝 Webhook System

CultiVue can broadcast real-time events to external endpoints (Home Assistant, Node-RED, alerting systems):

* **Event Types:**
  * `sensor_reading` — Triggered when new sensor telemetry data arrives.
  * `metric_alert` — Fired when a metric breaches defined safety ranges (e.g., pH > 7.0 or water level low).
  * `task_due` — Dispatched when scheduled garden routines require attention.
  * `harvest` — Emitted when a crop harvest is recorded.

Every webhook delivery includes an `X-Webhook-Signature` header in the form `sha256=<hex>`, computed as an HMAC-SHA256 of the request body with your webhook secret for cryptographic verification. Destination URLs are validated against private/internal address ranges to prevent SSRF.

---

## 🏗️ Architecture & Tech Stack

```
cultivue/
├── public/                       # Client assets (zero-build SPA)
│   ├── index.html                # SPA shell with modal/drawer overlays
│   ├── manifest.webmanifest      # PWA manifest
│   ├── favicon.svg / favicon.ico # Brand icons
│   ├── og-image.png              # Social preview (1200x630)
│   ├── icons/                    # PWA icon set (192/512/maskable, apple-touch)
│   ├── css/styles.css            # Design tokens, responsive layouts, themes
│   ├── js/
│   │   ├── app.js                # Core state, routing & garden selection
│   │   ├── api.js                # REST API client wrapper
│   │   ├── state.js              # Shared client state
│   │   ├── units.js / utils.js   # Unit conversion & helpers
│   │   ├── components/           # Overlays: modals, drawers, toasts, sheets
│   │   └── pages/                # dashboard, gardens, logs, tasks, calendar,
│   │                             # plants, seeds, locations, devices, settings, auth
│   └── fonts/                    # Self-hosted Material Symbols font files
├── server/                       # Express backend
│   ├── index.js                  # App bootstrap, Helmet CSP, static serving
│   ├── auth.js                   # Better Auth configuration
│   ├── database.js               # SQLite connection (better-sqlite3, WAL)
│   ├── devices.js                # Device registry, API keys, ingestion, retention
│   ├── webhooks.js               # HMAC-signed webhook dispatch
│   ├── recurrence.js             # Advanced task recurrence engine
│   ├── taskDueNotices.js         # Background task-due scheduler
│   ├── audit.js / validate.js    # Audit log & input validation helpers
│   ├── settings.js               # App settings store
│   ├── routes/                   # auth, calendar, devices, gardens, inventory,
│   │                             # logs, plants, settings, tasks, webhooks
│   ├── middleware/               # Rate limiters & CSRF guards
│   └── migrations/               # Sequential SQLite migrations (auto-applied)
├── docs/                         # API reference, firmware templates, screenshots
└── tests/                        # Mocha integration & regression suites
```

- **Backend:** Node.js, Express, SQLite via [`better-sqlite3`](https://github.com/WiseLibs/better-sqlite3) (synchronous execution, WAL mode).
- **Frontend:** Vanilla JavaScript, CSS Custom Properties, [Chart.js](https://www.chartjs.org/) for telemetry visualization.
- **Security:** [Better Auth](https://better-auth.com/) authentication, [Helmet](https://helmetjs.github.io/) CSP, password hashing, secure session cookies, SHA-256 API key hashing, HMAC webhook signatures, layered rate limiting.

---

## 🧪 Testing

The test suite exercises authentication, migrations, calendar sowing, task recurrence engines, device webhooks, sensor retention, and API endpoints:

```bash
# Run unit & integration test suites
npm test

# Run tests with coverage reporting (c8)
npm run test:coverage
```

---

## 📚 API Documentation

For the full REST API specification (including authentication endpoints, garden schemas, task payload definitions, and migration schemas), see [docs/api.md](docs/api.md).

---

## 📄 License

This project is open-source software licensed under the [MIT License](LICENSE).
