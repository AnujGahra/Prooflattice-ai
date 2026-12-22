# ProofLattice

**AI-Powered Document Verification and Participant Registration Platform**

ProofLattice combines a responsive participant registration portal with an intelligent document verification service. It extracts document fields using Tesseract OCR and optional Gemma 3 inference through Ollama, then compares extracted evidence against registration data using deterministic validation rules.

## Modules

| Module | Purpose | Local URL |
| --- | --- | --- |
| **ProofLattice Portal** | Participant registration, document uploads, verification status and registration history | http://localhost:3000 |
| **ProofLattice AI** | Document verification, OCR, local LLM extraction, evidence matching, administrator dashboard and verification reports | http://localhost:4000 |

## Screenshots

Actual application screenshots using synthetic demonstration data.

### Registration Portal

![Participant Registration](docs/screenshots/01-registration-portal.png)

### Document Upload

![Document Upload](docs/screenshots/02-document-upload.png)

### ProofLattice AI Login

![Administrator Login](docs/screenshots/03-verification-login.png)

### AI Verification Dashboard

![AI Verification Dashboard](docs/screenshots/05-admin-console.png)

### Document Verification Report

![Verification Report](docs/screenshots/06-verification-report.png)

<details>
<summary>More Screenshots</summary>

#### Login Validation

![Login Validation](docs/screenshots/04-login-validation.png)

#### Field Matching

![Field Matching](docs/screenshots/07-field-matching.png)

</details>

## Features

- Responsive participant registration portal.
- Identity document and degree certificate uploads.
- PDF, PNG, JPG and WEBP file support.
- English and Hindi OCR using Tesseract.
- Document preprocessing using Pillow and PyMuPDF.
- Optional local LLM extraction using Ollama and Gemma 3 4B.
- No external cloud LLM API key required.
- Automated matching of names, date of birth, college and academic domain.
- Extraction of CGPA, DGPA, division and academic year.
- Document marker detection and validation recommendations.
- Asynchronous document verification and real-time status polling.
- Detailed verification reports with structured JSON responses.
- Administrator authentication and review dashboard.
- Persistent registration and verification history.
- Server-to-server API authentication.
- Docker-based development deployment.

## Architecture

```mermaid
flowchart LR
    U[Participant] --> P["ProofLattice Portal"]
    P --> D[(MySQL)]
    P --> F[(Private Document Storage)]
    P -->|Authenticated REST API| V["ProofLattice AI"]
    V --> O["Python / Tesseract OCR"]
    O --> L["Optional Ollama / Gemma 3"]
    O --> R["Evidence Matching and Validation"]
    L --> R
    R --> H[(Verification History)]
    R -->|Structured Verification Result| P
    A[Administrator] --> V
```

## Verification Workflow

1. Participants enter their personal and academic details.
2. Participants upload their identity documents and degree certificates.
3. The registration portal stores the details and generates a verification job.
4. The documents are submitted to ProofLattice AI through an authenticated REST API.
5. Tesseract OCR extracts text from the uploaded documents.
6. The optional local LLM extracts structured information.
7. Validation rules compare extracted information with registration details.
8. The verification service generates a structured recommendation.
9. The registration portal retrieves the result.
10. Administrators can review the verification reports inside ProofLattice AI.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express.js, Multer |
| Database | MySQL |
| OCR | Tesseract OCR |
| Document Processing | Python, Pillow, PyMuPDF |
| Artificial Intelligence | Ollama, Google Gemma 3 4B |
| Communication | REST API |
| Authentication | API Token, Admin Authentication |
| Containerization | Docker, Docker Compose |
| Testing | Node.js Test Runner |

## Getting Started

Refer to [README_SETUP.md](README_SETUP.md) for detailed installation, environment configuration and troubleshooting instructions.

### 1. Configure Environment Variables

Create environment files from the provided templates:

```bash
cp portal/.env.example portal/.env
cp verification-service/.env.example verification-service/.env
cp .env.docker.example .env.docker
```

Generate a secure shared API token:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Configure the required credentials:

| File | Required Variables |
| --- | --- |
| `portal/.env` | DB_PASSWORD, VERIFY_API_KEY |
| `verification-service/.env` | INTERNAL_SERVICE_TOKEN, ADMIN_EMAIL, ADMIN_PASSWORD |
| `.env.docker` | MYSQL_ROOT_PASSWORD |

The `VERIFY_API_KEY` and `INTERNAL_SERVICE_TOKEN` must contain the same value.

Never commit private environment files or credentials to GitHub.

### 2. Run Using Docker

Install Docker Desktop or Docker Engine with Docker Compose.

Start Ollama:

```bash
docker compose --env-file portal/.env --env-file .env.docker up -d --wait ollama
```

Download the local AI model:

```bash
docker compose --env-file portal/.env --env-file .env.docker exec ollama ollama pull gemma3:4b
```

Build and start all services:

```bash
docker compose --env-file portal/.env --env-file .env.docker up -d --build
```

### Access the Applications

| Application | URL |
| --- | --- |
| ProofLattice Portal | http://localhost:3000 |
| ProofLattice AI | http://localhost:4000 |

### Docker Management

Check running services:

```bash
docker compose --env-file portal/.env --env-file .env.docker ps
```

View application logs:

```bash
docker compose --env-file portal/.env --env-file .env.docker logs -f portal verification
```

Stop services:

```bash
docker compose --env-file portal/.env --env-file .env.docker down
```

Persistent Docker volumes preserve database records, uploaded documents, verification history and downloaded models after normal shutdown.

## Run Locally Without Docker

### Prerequisites

- Node.js 20+
- Python 3
- MySQL Server
- Tesseract OCR
- Ollama (optional)

### Start ProofLattice AI

```bash
cd verification-service

python3 -m venv .venv

source .venv/bin/activate

pip install -r requirements.txt

npm ci

npm start
```

### Start ProofLattice Portal

Open a separate terminal from the project root:

```bash
cd portal

npm ci

npm start
```

If local LLM extraction is enabled, start Ollama and download the configured model:

```bash
ollama pull gemma3:4b
```

For OCR-only verification, configure:

```dotenv
OLLAMA_ENABLED=false
```

## API Overview

| Service | Method | Endpoint | Description |
| --- | --- | --- | --- |
| Portal | GET | `/api/health` | Service health |
| Portal | POST | `/api/register` | Submit registration and documents |
| Portal | GET | `/api/verification/:jobId` | Retrieve verification status |
| AI | GET | `/api/health` | Service health |
| AI | POST | `/api/v1/verify` | Authenticated document verification |
| AI | GET | `/api/v1/report/:jobId` | Retrieve verification report |
| AI | POST | `/api/admin/login` | Administrator authentication |
| AI | GET | `/api/admin/submissions` | Retrieve administrative reviews |

## Project Structure

```text
prooflattice/
├── portal/
│   ├── public/
│   ├── src/
│   ├── tests/
│   ├── schema.sql
│   ├── .env.example
│   └── Dockerfile
│
├── verification-service/
│   ├── public/
│   ├── src/
│   ├── ocr/
│   ├── tests/
│   ├── requirements.txt
│   ├── .env.example
│   └── Dockerfile
│
├── docs/
│   └── screenshots/
│
├── compose.yaml
├── .env.docker.example
├── .gitignore
├── README_SETUP.md
└── README.md
```

## Testing

Run portal tests:

```bash
cd portal
npm ci
npm test
```

Run AI verification tests:

```bash
cd verification-service
npm ci
npm test
```

| Module | Unit Tests Passed |
| --- | --- |
| ProofLattice Portal | 5/5 |
| ProofLattice AI | 50/50 |
| **Total** | **55/55** |

Additional checks include synthetic document OCR verification, administrator authentication, form validation, error handling and report rendering.

Full Docker execution, end-to-end MySQL registration and Gemma inference remain to be independently validated.

## Security and Data Handling

- Server-to-server verification uses API token authentication.
- Administrator review endpoints require authentication.
- Private credentials and uploaded documents are excluded from Git.
- Docker services publish application ports on localhost.
- Registration-history endpoints require additional authorization before production deployment.
- Verification recommendations are not proof of legal identity or document authenticity.
- Only synthetic or authorized documents should be used for demonstration.

## Future Enhancements

- Role-based access control.
- Advanced document tampering detection.
- Support for additional document types.
- Improved multilingual OCR.
- Automated document classification.
- Scalable background job processing.
- Advanced analytics and monitoring.
- Cloud deployment and CI/CD integration.
