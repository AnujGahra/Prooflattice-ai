# ProofLattice

**AI-assisted document verification and participant registration.**

ProofLattice combines a responsive registration portal, a local document-analysis service, and an administrative review console. It extracts document fields with Tesseract OCR and optional Gemma 3 inference through Ollama, then compares extracted evidence against registration data using deterministic validation rules.

> Development/demo project: results are recommendations for review, not proof of legal identity, document authenticity or institutional approval.

## Modules

| Module | Purpose | Local URL |
| --- | --- | --- |
| **ProofLattice Portal** | Registration, document uploads, verification status and history | http://localhost:3000 |
| **ProofLattice AI** | Local OCR, optional LLM extraction, matching and document-marker detection | http://localhost:4000 |
| **ProofLattice Console** | Authenticated admin review, extracted fields, reports and history | http://localhost:4000/admin.html |

## Screenshots

Actual UI captures using fictional data. The registration screens are a static frontend preview; the Console and report use the running verification service with OCR enabled on clearly marked synthetic PDFs, and Ollama disabled.

### Registration portal

![Participant registration](docs/screenshots/01-registration-portal.png)

### Admin console

![Administrative review dashboard](docs/screenshots/05-admin-console.png)

### Verification report

![Extracted fields and sample-document marker warning](docs/screenshots/06-verification-report.png)

<details>
<summary>More screenshots</summary>

#### Document upload and declaration
![Document upload fields](docs/screenshots/02-document-upload.png)

#### Verification login
![Administrator login](docs/screenshots/03-verification-login.png)

#### English login validation
![Invalid credentials message](docs/screenshots/04-login-validation.png)

#### Field matching
![Comparison of registered values with extracted evidence](docs/screenshots/07-field-matching.png)

</details>

## Features

- Registration form with field validation, identity and degree-certificate uploads.
- PDF, PNG, JPG and WEBP support (10 MB per document).
- English and Hindi OCR using Tesseract, Pillow preprocessing and PyMuPDF.
- Optional local LLM extraction using Ollama and Gemma 3 4B; no cloud LLM API key required.
- Evidence matching for names, date of birth, college and academic domain.
- Certificate extraction for CGPA, DGPA, division and academic year where present.
- Valid, invalid and manual-review recommendations, including sample/invalid-document marker checks.
- Background verification jobs, status polling, JSON reports and registration history.
- Server-to-server token authentication and separate administrator login.
- Docker Compose configuration with persistent MySQL, uploads, review history and model volumes.

## Architecture

```mermaid
flowchart LR
  U[Participant] --> P["Portal · Node.js / Express"]
  P --> D[(MySQL)]
  P --> F[(Private uploads)]
  P -->|Authenticated REST verification| V["Verification service · Node.js / Express"]
  V --> O["Python / Tesseract OCR"]
  O --> L["Optional Ollama / Gemma 3"]
  O --> R["Evidence matching and rules"]
  L --> R
  R --> H[(Verification history)]
  R -->|Structured result| P
  A[Administrator] --> V
```

1. The portal receives registration details and documents and records a job.
2. It submits a background verification request to the verification service.
3. OCR extracts text; the optional local LLM extracts structured fields.
4. Rules compare the evidence and produce a recommendation.
5. The portal polls the job state, and admins can review the report.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js 20+, Express, Multer |
| Database | MySQL |
| OCR / PDF | Python 3, Tesseract OCR, Pillow, PyMuPDF |
| Local AI | Ollama, Google Gemma 3 4B |
| Deployment | Docker, Docker Compose |
| Testing | Node.js built-in test runner |

## Getting started

See [README_SETUP.md](README_SETUP.md) for the complete environment variable reference, Windows/macOS/Linux setup, local MySQL configuration, and troubleshooting.

### 1. Configure environment files

The ZIP includes private environment files with blank secret values. If cloning from GitHub, create them from the committed examples:

```bash
cp portal/.env.example portal/.env
cp verification-service/.env.example verification-service/.env
cp .env.docker.example .env.docker
```

Generate a random shared token:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

| File | Required credentials |
| --- | --- |
| portal/.env | DB_PASSWORD, VERIFY_API_KEY |
| verification-service/.env | INTERNAL_SERVICE_TOKEN, ADMIN_PASSWORD |
| .env.docker | MYSQL_ROOT_PASSWORD (Docker only) |

Set VERIFY_API_KEY and INTERNAL_SERVICE_TOKEN to the same generated token. Choose your preferred ADMIN_EMAIL and strong, distinct passwords. Do not commit private environment files.

### 2. Run with Docker

Install Docker Desktop or Docker Engine with the Compose v2 plugin. From the repository root:

```bash
docker compose --env-file portal/.env --env-file .env.docker up -d --wait ollama
docker compose --env-file portal/.env --env-file .env.docker exec ollama ollama pull gemma3:4b
docker compose --env-file portal/.env --env-file .env.docker up -d --build
```

The first run requires internet and disk space for dependencies, images and the model. Ollama defaults to CPU inference. For OCR-only operation set OLLAMA_ENABLED=false and skip the model download.

Open http://localhost:3000 or http://localhost:4000. The console is at http://localhost:4000/admin.html after signing in.

```bash
docker compose --env-file portal/.env --env-file .env.docker ps
docker compose --env-file portal/.env --env-file .env.docker logs -f portal verification
docker compose --env-file portal/.env --env-file .env.docker down
```

Normal shutdown preserves named volumes. Do not add the -v flag unless you intend to erase Docker-stored database records, uploaded documents, review history and models.

### 3. Run locally

Install Node.js 20+, MySQL, Python 3, Tesseract with language packs and optional Ollama. Create the dedicated database/account per the [setup guide](README_SETUP.md).

Start the verification service (Terminal 1; macOS/Linux):

```bash
cd verification-service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm ci
npm start
```

Start the registration portal (Terminal 2, from the root):

```bash
cd portal
npm ci
npm start
```

Run Ollama separately if local LLM extraction is enabled. See the setup guide for Windows commands.

## API overview

| Service | Route | Purpose |
| --- | --- | --- |
| Portal | GET /api/health | Process health |
| Portal | POST /api/register | Submit registration and documents |
| Portal | GET /api/verification/:jobId | Poll verification state |
| Verification | GET /api/health | Process health |
| Verification | POST /api/v1/verify | Authenticated document verification |
| Verification | GET /api/v1/report/:jobId | Retrieve active report with service token |
| Verification | POST /api/admin/login | Administrator session |
| Verification | GET /api/admin/submissions | Authenticated admin review list |

## Project structure

```text
prooflattice/
├── portal/                   # Registration UI, API and MySQL integration
│   ├── public/
│   ├── src/
│   ├── tests/
│   ├── schema.sql
│   ├── .env.example
│   └── Dockerfile
├── verification-service/    # OCR, optional LLM, matching and admin UI
│   ├── public/
│   ├── src/
│   ├── ocr/
│   ├── tests/
│   ├── requirements.txt
│   ├── .env.example
│   └── Dockerfile
├── docs/screenshots/         # Actual UI captures with synthetic data
├── compose.yaml
├── .env.docker.example
├── README_SETUP.md
└── README.md
```

## Testing

```bash
cd portal
npm ci
npm test

cd ../verification-service
npm ci
npm test
```

All 55 existing unit tests pass (5 portal, 50 verification). A direct verification API smoke test exercised English OCR on synthetic PDFs and detected the sample markers. Browser checks covered form validation, admin login and English error feedback, review filtering, and report rendering.

Not independently tested here: MySQL-backed registration end to end, the full Docker build and Compose startup, and Gemma inference.

## Security and data handling

- Local development/demo setup; not a production-ready identity system.
- The existing portal registration-history read and bulk-delete endpoints are unauthenticated. Add authorization and per-user access control before exposing the service or processing production data.
- Docker publishes only app ports on host loopback; MySQL and Ollama remain internal.
- Never commit actual participant documents, review history, database dumps, private environment files, or screenshots with personal information.
- Document matching and watermark checks are not forensic authentication; use authorized reviewers and official validation when appropriate.
- Before publishing the repository, ensure that you have rights to share the underlying source and assets. Branding changes do not establish ownership. No license is asserted; choose one only once the relevant rights are confirmed.
