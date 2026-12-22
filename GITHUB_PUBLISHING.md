# GitHub publishing checklist

**Repository name:** prooflattice-ai

**Description:** AI-assisted document verification platform with participant registration, multilingual OCR, optional local LLM extraction, rule-based matching, an admin review console, and Docker Compose deployment.

**Topics:** document-verification, ocr, tesseract, ollama, gemma, nodejs, expressjs, mysql, python, docker-compose.

Create a new GitHub repository named prooflattice-ai without initializing another README. Then run from the extracted ZIP root:

```bash
git init
git add .
git status
git diff --cached --name-only
git commit -m "Initialize ProofLattice document verification platform"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/prooflattice-ai.git
git push -u origin main
```

Replace YOUR_USERNAME with your GitHub username. If the repository already has a remote, inspect it with git remote -v and use the correct existing remote instead.

Before committing, inspect staged files. Only the sanitized env examples should be staged, not portal/.env, verification-service/.env, or .env.docker. Verify that uploaded documents and runtime history are not staged. Keep docs/screenshots/ and README.md together so GitHub displays the screenshot gallery automatically.

**Before making it public**, check that you own or have permission to publish the underlying source and assets. The branding change does not establish ownership. Choose a license only if you have rights to grant it.
