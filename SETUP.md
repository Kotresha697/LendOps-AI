# Windows setup

See [README.md](README.md) for the architecture, security notes, API endpoints, tests, and feature limitations. These steps run the local borrower portal, bank portal, backend, and a separate development MongoDB database.

## Requirements

- Python 3.10+ and the Python launcher (`py`)
- Node.js and npm
- MongoDB listening on `127.0.0.1:27017`

## Configure Python and secrets

Run these commands from the project directory (the directory containing `backend\`):

```powershell
py -3.10 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Edit `.env` before first launch. Set unique values for `JWT_SECRET` and `ADMIN_PASSWORD`; add Gemini/Geoapify/Setu credentials only if you use those integrations. `.env` is ignored by Git. The default MongoDB database is `lendops_ai_dev`, not the original `hackathon` database.

If `.env` already exists, do not overwrite it with the example; merge the settings you need.

## Start the services

Start MongoDB first. In a backend terminal at the project directory:

```powershell
.\run_backend.ps1
```

The backend listens on `http://127.0.0.1:8000`. Interactive API documentation is at `http://127.0.0.1:8000/docs`.

In another terminal:

```powershell
Set-Location frontend\Lending-Application
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm install --legacy-peer-deps
npm start
```

The borrower portal uses port `5000`.

In a third terminal:

```powershell
Set-Location frontend\Bank-Admin
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm install --legacy-peer-deps
npm start
```

The bank portal uses port `3000`. Sign in with the administrator values configured in `.env`.

## Tests

From the project directory:

```powershell
.\.venv\Scripts\python.exe -m pytest backend --ignore=backend/test_api.py -q
```

Tests use synthetic data and fake MongoDB collections. Live external API behavior requires valid credentials and is not simulated.
