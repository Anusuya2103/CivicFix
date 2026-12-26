# CivicFix

CivicFix turns a resident's report into a reviewable, bilingual, trackable civic complaint. The department portal is deliberately mocked; this project does not contact a government agency or create an official complaint.

## Architecture

```mermaid
flowchart LR
	Citizen[React citizen portal] -->|report + optional photo| API[FastAPI SSE endpoint]
	API --> Agent[Bounded plan / act / observe loop]
	Agent --> Tools[Validated civic tool registry]
	Tools --> Departments[Local department and SLA JSON]
	Tools --> DB[(SQLite complaints and timeline)]
	Agent -->|live step events| Citizen
	Citizen -->|explicit approval| Filing[Mock department portal tool]
	Filing --> DB
	API --> LLM[Optional OpenAI-compatible vision and tool calling]
```

The agent has an eight-step ceiling, validates every tool payload with Pydantic, retries a failed tool once, and falls back to local routing and drafting when the provider is not configured or fails. Filing and escalation are kept outside the agent loop and require explicit approval. The local demo uses sample Chennai reports and OpenStreetMap tiles.

## Run locally

Requirements: Python 3.11+ and Node.js 20.19+ or 22.12+.

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
npm install
Copy-Item backend/.env.example backend/.env
```

Start the API and frontend in separate terminals:

```powershell
python -m uvicorn app.main:app --app-dir backend --reload --port 8000
npm run dev
```

The frontend is at `http://localhost:5173`; Vite proxies `/api` to port 8000. Without an LLM key, the local tool loop and mock filing remain usable. For model tool calling and photo vision, set `LLM_PROVIDER=openai-compatible` (or `openai`), `LLM_MODEL`, and `LLM_API_KEY` in `backend/.env`. Set `LLM_BASE_URL` for an OpenAI-compatible endpoint. Never commit `.env` files.

## Tests and evaluation

```powershell
python -m pytest
python backend/evals/run_eval.py
npm run lint
npm run build
```

The checked-in synthetic evaluation set contains 30 short text reports across six local departments. Current deterministic baseline: **30/30 department routes (100%)** and **30/30 text-only severity labels (100%)**. These are keyword/phrase-fixture results, not a claim of real-world model accuracy; photo severity requires a configured vision model and human review.

## Deploy free

`render.yaml` defines a free Render web service for FastAPI and a free static site for Vite. Create a public GitHub repository, push this project, then connect it to Render and deploy the blueprint. Add `LLM_API_KEY` as a secret in the API service if model-backed analysis is desired; the fallback works without it. The generated static URL and API URL are configured in the blueprint.

The free API filesystem is ephemeral, so its SQLite file is suitable only for this demo. Free instances may sleep between visits. School and hospital proximity points are illustrative demo coordinates, not verified points of interest. Use durable storage, authentication, rate limiting, and a real department integration before any real-world deployment.

## Demo and privacy

See [DEMO.md](DEMO.md) for a recording outline designed to stay under three minutes. The included portal is a mock. Do not enter sensitive personal information: contact-like phone numbers and email addresses are redacted before agent processing; report text and approximate locations are persisted in the local demo database/browser storage.
# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
