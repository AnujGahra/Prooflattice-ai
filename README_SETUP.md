# ProofLattice Portal + ProofLattice AI — setup and run guide

This version uses ProofLattice branding and English user-facing error messages.
It includes environment templates, Python requirements, Dockerfiles, Compose and
this guide. The registration and verification workflow is preserved. Do not commit real .env files or share real registration documents.

## 1. Project structure and ports

- **ProofLattice Portal**: registration web UI and Node.js/Express API, backed by MySQL.
- **ProofLattice AI**: Node.js/Express document verification and admin panel, Python/Tesseract
  OCR (English/Hindi), and optional local Gemma 3 4B extraction through Ollama.
- ProofLattice Portal calls ProofLattice AI's `/api/v1/verify` with the shared token as `x-api-key`.
- MySQL stores registrations; uploaded files live in portal/uploads.
  ProofLattice AI stores verification history in verification-service/data.
- Local URLs: http://localhost:3000 (portal), http://localhost:4000 (verification
  service), http://localhost:4000/admin.html (admin).
- Local MySQL: port 3306. Local Ollama: port 11434.

## 2. Fill in the missing credentials

The ZIP includes blank private .env files. When cloning from GitHub, first copy
the committed examples (the actual .env files are gitignored):

    cp portal/.env.example portal/.env
    cp verification-service/.env.example verification-service/.env
    cp .env.docker.example .env.docker

On Windows PowerShell use Copy-Item instead of cp if preferred. The last file
is needed only for Docker. Open both project .env files and fill in the
required secrets. Defaults are for local development.

Generate a strong shared token once using Node.js:

    node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"

| File | Key | Enter |
|---|---|---|
| verification-service/.env | INTERNAL_SERVICE_TOKEN | Generated token (minimum 24 characters) |
| portal/.env | VERIFY_API_KEY | The exact same generated token |
| verification-service/.env | ADMIN_EMAIL | Your chosen admin email (default admin@example.com) |
| verification-service/.env | ADMIN_PASSWORD | Strong admin password, minimum 8 characters |
| portal/.env | DB_PASSWORD | Password for the dedicated MySQL account |
| .env.docker | MYSQL_ROOT_PASSWORD | A separate strong password for Docker's MySQL root account |

The last file is needed only for Docker. Generate separate random passwords
(e.g. with the same Node command) if you do not have existing credentials.
Hex values avoid escaping issues between dotenv, Docker Compose and command shells.
Never use the same password for all accounts.

### ProofLattice Portal variables

| Variable | Local default | Meaning |
|---|---|---|
| PORT | 3000 | HTTP port |
| HOST | 127.0.0.1 | Bind address |
| APP_BASE_URL | http://localhost:3000 | Legacy example setting; current app does not read it |
| DB_HOST | 127.0.0.1 | MySQL host |
| DB_PORT | 3306 | MySQL port |
| DB_NAME | prooflattice | Database name |
| DB_USER | prooflattice_app | Dedicated MySQL account |
| DB_PASSWORD | blank | Required MySQL password |
| VERIFY_API_URL | http://127.0.0.1:4000 | Verification service address |
| VERIFY_API_KEY | blank | Required shared service token |
| REQUEST_TIMEOUT_MS | 290000 | Verification request timeout (ms) |
| UPLOAD_DIR | ./uploads | Private saved documents directory |
| MAX_FILE_MB | 10 | Upload limit per document (keep at 10; verifier also enforces 10 MB) |

### ProofLattice AI variables

| Variable | Local default | Meaning |
|---|---|---|
| PORT | 4000 | HTTP port |
| INTERNAL_SERVICE_TOKEN | blank | Required shared API token, minimum 24 characters |
| ADMIN_EMAIL | admin@example.com | Admin account email |
| ADMIN_PASSWORD | blank | Required admin password, minimum 8 characters |
| PYTHON_CMD | python3 | Python executable |
| TESSERACT_CMD | tesseract | Tesseract executable or full path |
| OCR_LANG | eng+hin | OCR languages; use eng if Hindi data is unavailable |
| OCR_MAX_PAGES | 4 | Maximum PDF pages processed |
| OCR_TIMEOUT_SECONDS | 90 | Per Tesseract command timeout in seconds (Node also has a hardcoded overall OCR limit) |
| OLLAMA_ENABLED | true | Enable optional local LLM |
| OLLAMA_BASE_URL | http://127.0.0.1:11434 | Local Ollama endpoint |
| OLLAMA_MODEL | gemma3:4b | Model name; pull this before verification |
| OLLAMA_TIMEOUT_MS | 60000 | LLM request timeout in ms |
| VERIFY_URL | http://127.0.0.1:4000 | Used only by examples/send_sample.mjs |

JWT_SECRET appears in an existing test, not the runtime. Admin sessions are
random in-memory tokens, so the app does not require a JWT secret. Ollama
runs locally; no OpenAI, Gemini or other cloud API key is required.

## 3. Run locally without Docker

### Install prerequisites

- Node.js 20 or later, npm, Python 3, MySQL Server and Tesseract OCR.
- Pillow and PyMuPDF (install in the steps below).
- Ollama for Gemma (optional; not required for OCR-only mode).

On macOS with Homebrew, for example:

    brew install node python mysql tesseract tesseract-lang
    brew services start mysql

On Ubuntu/Debian, assuming Node.js >= 20 is installed:

    sudo apt update
    sudo apt install python3 python3-venv python3-pip mysql-server tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin
    sudo systemctl start mysql

On Windows, install Node.js, Python and MySQL Server; install Tesseract with
English and Hindi language data. Make sure Python is on PATH and set:

    PYTHON_CMD=python
    TESSERACT_CMD=C:\Program Files\Tesseract-OCR\tesseract.exe

Use your actual Tesseract location. On Linux/macOS keep the defaults if both
executables are on PATH. Verify with:

    node -v
    python3 --version
    tesseract --version
    tesseract --list-langs

On Windows substitute python for python3 and use the full path to tesseract.exe
if it is not in PATH. Confirm that both eng and hin are listed, or switch OCR_LANG=eng.

### Create the local MySQL database and user

Connect as a MySQL administrator, e.g. `mysql -u root -p` (or `sudo mysql` on
systems using socket authentication; some new installs have different setup).
Run the SQL below once for a new database. Replace YOUR_DB_PASSWORD with
the very same password in portal/.env before executing. Use a dedicated
account, not root, for the portal. Adjust names in both places if you choose
different DB_NAME/DB_USER.

    CREATE DATABASE IF NOT EXISTS prooflattice
      CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    CREATE USER IF NOT EXISTS 'prooflattice_app'@'localhost'
      IDENTIFIED BY 'YOUR_DB_PASSWORD';
    GRANT ALL PRIVILEGES ON prooflattice.* TO 'prooflattice_app'@'localhost';
    EXIT;

If the account already exists, use its existing password or intentionally
change it with an administrator; CREATE USER IF NOT EXISTS does not reset its
password. The portal automatically initializes its tables using schema.sql
when it starts. No manual schema import is needed.

### Start Ollama (optional, recommended)

Install Ollama using the instructions for your OS from https://ollama.com.
If Ollama is not already running, open a separate terminal and start it:

    ollama serve

Then, in another terminal:

    ollama pull gemma3:4b
    ollama list

The model download needs internet, several GB of disk space and sufficient RAM.
If you wish to run without Ollama, set OLLAMA_ENABLED=false in verification-service/.env.

### Terminal 1 — start ProofLattice AI

From the extracted ZIP's root folder, on macOS/Linux:

    cd verification-service
    python3 -m venv .venv
    source .venv/bin/activate
    python -m pip install -r requirements.txt
    npm ci
    npm start

For Windows PowerShell, use:

    cd verification-service
    python -m venv .venv
    .\.venv\Scripts\Activate.ps1
    python -m pip install -r requirements.txt
    npm ci
    npm start

Ensure PYTHON_CMD=python in the Windows .env, or set it to the absolute path
of .venv\Scripts\python.exe if you cannot activate the environment.
Do not close this terminal while using the portal.

### Terminal 2 — start ProofLattice Portal

From the extracted ZIP's root folder:

    cd portal
    npm ci
    npm start

Open http://localhost:3000 to register and http://localhost:4000/admin.html for
the verification admin panel. Log in with the ADMIN_EMAIL and ADMIN_PASSWORD
you chose.

Check health:

    curl http://localhost:4000/api/health
    curl http://localhost:3000/api/health

Each should return JSON with ok: true. This checks the HTTP process, not a
full document verification or whether the model was downloaded.

## 4. Run everything with Docker Compose

Install Docker Desktop or Docker Engine plus the Compose v2 plugin.
You do **not** need to install MySQL, Node.js, Python, Tesseract or Ollama
separately for this method. The images install or provide those dependencies.

Fill all secret values in both project .env files and the root .env.docker
as described above. Keep DB_NAME and DB_USER the same in the portal file.
From the extracted ZIP root (where compose.yaml is), run:

    docker compose --env-file portal/.env --env-file .env.docker up -d --wait ollama
    docker compose --env-file portal/.env --env-file .env.docker exec ollama ollama pull gemma3:4b
    docker compose --env-file portal/.env --env-file .env.docker up -d --build

If you set a different OLLAMA_MODEL, pull that model instead. For OCR-only mode,
set OLLAMA_ENABLED=false and skip the model pull (Compose still starts Ollama).
The first run needs internet for image/dependency/model downloads. By default,
the Ollama container runs on CPU; a compatible GPU configuration may require
additional host-specific settings. On slow systems, increase OLLAMA_TIMEOUT_MS
and REQUEST_TIMEOUT_MS if needed, noting the separate hardcoded OCR limit.

Compose supplies the internal hostnames and platform-specific paths:

| Setting | Local | Docker |
|---|---|---|
| ProofLattice Portal HOST | 127.0.0.1 | 0.0.0.0 (inside container only) |
| DB_HOST | 127.0.0.1 | mysql |
| VERIFY_API_URL | http://127.0.0.1:4000 | http://verification:4000 |
| OLLAMA_BASE_URL | http://127.0.0.1:11434 | http://ollama:11434 |
| PYTHON_CMD | python3 | /opt/ocr-venv/bin/python |
| TESSERACT_CMD | tesseract | tesseract |
| UPLOAD_DIR | ./uploads | /app/uploads |

Container HTTP ports are fixed at 3000 and 4000, mapped to host loopback only.
MySQL and Ollama are reachable on the internal Compose network, not published
on the host. Docker initializes MySQL using DB_NAME, DB_USER and DB_PASSWORD
from portal/.env and the root password from .env.docker. The portal
creates its schema itself. Local and Docker databases are separate.
Do not run local and Docker app instances concurrently on the same host ports.

Open the same local URLs as above after all services are healthy.

### Check status, logs or stop

    docker compose --env-file portal/.env --env-file .env.docker ps
    docker compose --env-file portal/.env --env-file .env.docker logs -f portal verification
    docker compose --env-file portal/.env --env-file .env.docker exec ollama ollama list
    docker compose --env-file portal/.env --env-file .env.docker down

The four named volumes preserve MySQL rows, participant uploads, verification
history and Ollama models after a normal `down`. Do not use `down -v`
unless you intentionally want to erase all four volumes and their data.
MySQL initialization credentials only take effect on the first run with a fresh
volume; changing .env values later does not automatically change existing users.

## 5. Checks and troubleshooting

- Config error: fill all required credentials; the shared API token must match on
  both sides and must contain at least 24 characters.
- MySQL access denied: verify DB_NAME/DB_USER/DB_PASSWORD and account grants.
- Connection refused: check the services and correct URL; use
  Docker service names inside containers, not localhost.
- OCR errors: confirm Python requirements, Tesseract executable and language data.
- Model unavailable/timeouts: verify Ollama is running and the configured model
  is installed. The service can fall back to OCR/rule-based extraction.
- If port 3000 or 4000 is busy, stop the conflicting application. For Docker,
  change the host side of the port mapping in compose.yaml if needed.
- The ProofLattice Portal history API contains unauthenticated read and bulk-delete
  endpoints. Protect those endpoints and add authentication/authorization,
  TLS, secret management and a suitable data-retention policy before exposing
  outside a trusted local development environment. ProofLattice AI itself has an
  admin login and server-to-server token; these do not secure ProofLattice Portal history.

## 6. Verification performed

All 55 existing Node.js tests passed (ProofLattice Portal: 5, ProofLattice AI: 50).
ProofLattice AI HTTP startup, health endpoint, admin login and invalid API key
rejection were smoke-tested with temporary credentials and Ollama disabled.
The Compose YAML parsed successfully. Docker, MySQL Server and Ollama were
not available in the test environment, so the full Docker build and end-to-end
registration/model flow have not been executed. A direct verification API test
using synthetic PDFs also exercised OCR and the sample-marker detection.
The screenshots show the actual UI with synthetic data; the registration form
was rendered using a local static preview and the Console used the live
verification service with OCR enabled and Ollama disabled.
