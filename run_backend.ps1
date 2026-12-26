<#
Start the backend with the project-local virtual environment.
#>
$ErrorActionPreference = "Stop"

$python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    throw "Project virtual environment not found. Run: py -3.10 -m venv .venv"
}

& $python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
