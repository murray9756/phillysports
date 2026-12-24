# Contributing to PhillySports.com

## Quick Start

### 1. Clone the repo
```bash
git clone https://github.com/murray9756/phillysports.git
cd phillysports
```

### 2. Install dependencies
```bash
npm install
```

### 3. Run locally
```bash
node server.js
```
Open http://localhost:8000

## Using Claude Code

Claude Code is an AI assistant that understands this codebase.

### Install
```bash
npm install -g @anthropic-ai/claude-code
```

### Run
```bash
cd phillysports
claude
```

Claude will read the `CLAUDE.md` file and understand the project architecture, APIs, and patterns.

## Making Changes

### Create a branch
```bash
git checkout -b your-feature-name
```

### Commit and push
```bash
git add .
git commit -m "Description of your changes"
git push origin your-feature-name
```

### Open a Pull Request
1. Go to https://github.com/murray9756/phillysports
2. Click "Compare & pull request"
3. Describe your changes
4. Submit for review

Pull requests automatically get a **Vercel preview URL** so you can test your changes before merging.

## GitHub Authentication

If git asks for credentials when pushing:

1. Create a token: https://github.com/settings/tokens/new
   - Check `repo` permission
   - Click "Generate token"
2. Use your GitHub username and the token as password

Or install GitHub CLI:
```bash
brew install gh
gh auth login
```

## Project Structure

```
/api/           - Serverless API endpoints (Vercel)
/js/            - Shared JavaScript components
/css/           - Stylesheets
/mobile-app/    - React Native mobile app
/*.html         - Page templates
```

See `CLAUDE.md` for detailed architecture.

## Questions?

Contact Kevin at kevin@phillysports.com
