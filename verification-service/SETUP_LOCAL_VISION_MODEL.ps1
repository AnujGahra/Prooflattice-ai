$ErrorActionPreference = "Stop"

Write-Host "Checking Ollama installation..." -ForegroundColor Cyan
$ollama = Get-Command ollama -ErrorAction SilentlyContinue
if (-not $ollama) {
    Write-Host "Ollama is not installed. Install Ollama for Windows from its official website, then reopen PowerShell." -ForegroundColor Yellow
    exit 1
}

Write-Host "Downloading Google Gemma 3 4B model..." -ForegroundColor Cyan
ollama pull gemma3:4b
if ($LASTEXITCODE -ne 0) {
    throw "Model download failed. Check network access and Ollama status."
}

Write-Host "Installed model:" -ForegroundColor Green
ollama list
Write-Host "Next: set OLLAMA_ENABLED=true and OLLAMA_MODEL=gemma3:4b in .env." -ForegroundColor Green
