# git-sense

A local AI assistant that watches your Git repositories and explains changes
in natural language. It generates commit summaries, PR descriptions, risk
reports, and commit messages — all powered by a local LLM running through
**Ollama** (or any OpenAI-compatible endpoint).

Everything runs on your machine.

---

## Features

- **Repository watcher** — track multiple repos; new commits are indexed automatically.
- **AI diff summary** — purpose, business impact, potential bugs, suggested tests, reviewer, complexity.
- **PR description generator** — structured Markdown, one-click copy.
- **Commit message suggester** — imperative, conventional-style messages.
- **Risk detector** — deterministic heuristics for migrations, dependency files, infra-as-code, secrets, workers.
- **Timeline** — recent commits across all repos, grouped by day.
- **Recap** — "where did I leave off" summary from recent history.
- **Dashboard** — React + Vite + Tailwind, dark mode, refresh-on-demand.

---

## Stack

| Layer    | Choice                                    |
|----------|-------------------------------------------|
| Backend  | Node.js + TypeScript + Express            |
| Git      | simple-git                                |
| Watcher  | chokidar (filesystem hints) + polling     |
| LLM      | OpenAI-compatible client (`fetch`-based)  |
| Frontend | React 18 + Vite 6 + TailwindCSS           |
| Markdown | react-markdown + remark-gfm               |
| Database | SQLite via Prisma                         |

---

## Setup

### 1. Prerequisites

- **Node.js ≥ 20**
- **Ollama** installed and running (`ollama serve`) — or any OpenAI-compatible server.
- A recommended local model, e.g.:

  ```bash
  ollama pull qwen2.5:7b     # default in .env.example
  # alternatives:
  ollama pull llama3.1:8b
  ollama pull deepseek-r1:7b
  ollama pull gemma2:9b
  ollama pull glm4:9b
  ```

  If `LLM_AUTO_PULL=true` (default), git-sense will automatically pull the
  configured model on first boot.

### 2. Configure

```bash
cp .env.example .env
# review and adjust .env (LLM_MODEL, LLM_BASE_URL, etc.)
```

### 3. Install + migrate

```bash
npm install
npm run db:push        # create the SQLite schema
```

### 4. Run

```bash
npm run dev
```

- Backend:  http://localhost:4001  (API at `/api/*`)
- Frontend: http://localhost:5173  (proxies `/api` → backend)

Open http://localhost:5173, go to **Settings**, and add a repository
(give it a name and an absolute path to a local Git repo).

## Docker

The Docker setup packages the React frontend and Express API into one app
container on port `6868`. Ollama or another OpenAI-compatible LLM server runs
outside the app container and is reached through `LLM_BASE_URL`.

```bash
docker compose up --build
```

Open http://localhost:6868 after the container starts. The entrypoint creates
the SQLite schema automatically with `prisma db push`, and the database is
persisted through the `./database:/app/database` volume.

For Ollama running on the host, the compose default maps the container's
`LLM_BASE_URL` to `http://host.docker.internal:11434/v1`. To override it for
Docker without changing your local development `.env`, set `DOCKER_LLM_BASE_URL`:

```bash
DOCKER_LLM_BASE_URL=http://host.docker.internal:11434/v1
```

On Linux, the compose file includes `host.docker.internal:host-gateway`. If
your Docker version does not support that mapping, run Ollama in a reachable
container network or adapt compose to use host networking.

Repositories must be mounted into the container before git-sense can inspect
them. Add a volume in `docker-compose.yml`, for example:

```yaml
volumes:
  - ./database:/app/database
  - /home/you/projects:/repos
```

Then add repositories in the UI using container paths such as
`/repos/my-project`. Existing repository paths stored in SQLite must also match
the paths visible inside the container.

## Language support

The dashboard supports English and Vietnamese. On the first visit, git-sense
uses Vietnamese when the browser's preferred locale starts with `vi`; all
other browser locales default to English. Use the `EN` / `VI` button in the
top bar to switch languages. The choice is saved in browser local storage and
restored on later visits. API requests that omit `locale`, or provide an
unsupported value, safely fall back to English.

The selected language applies to the dashboard UI, AI summaries, PR
descriptions, summary Markdown, and automated risk reports. Summary and PR
results are cached separately for each language. When the language changes,
an open summary or PR description is hidden; click **Generate summary** or
**PR description** again to produce or retrieve the report in the new
language. Risk reports refresh automatically without invoking the LLM.

Suggested commit messages remain in English so they follow conventional
commit style. Existing Git commit history, repository names and paths are
source data and are never translated. The recap API also remains in English.

---

## Using a different LLM backend

The LLM client is OpenAI-compatible, so any provider that exposes
`/v1/chat/completions` works. Set these in `.env`:

| Backend        | `LLM_BASE_URL`                        | `LLM_API_KEY`          | `LLM_MODEL`           |
|----------------|---------------------------------------|------------------------|-----------------------|
| Ollama         | `http://localhost:11434/v1`           | (empty)                | `qwen2.5:7b`          |
| LM Studio      | `http://localhost:1234/v1`            | `lm-studio`            | model name           |
| GLM (Zhipu)    | `https://open.bigmodel.cn/api/paas/v4`| your API key           | `glm-4-plus`         |
| DeepSeek       | `https://api.deepseek.com/v1`         | your API key           | `deepseek-chat`      |
| Qwen DashScope | `https://dashscope.aliyuncs.com/compatible-mode/v1` | your API key  | `qwen-plus`          |

For local servers you don't need to change `LLM_API_KEY`; it's only sent
when non-empty.

---

## Project layout

```
git-sense/
├── backend/
│   ├── src/
│   │   ├── ai/         # LLM client + service orchestrator
│   │   ├── git/        # simple-git wrapper + risk detector
│   │   ├── prompts/    # prompt templates
│   │   ├── watcher/    # repo watcher
│   │   ├── db/         # Prisma client + stores
│   │   ├── api/        # Express routes
│   │   └── config/     # env + logger
│   └── prisma/         # schema + seed
├── frontend/
│   └── src/
│       ├── dashboard/  # AI summary card
│       ├── repo/       # per-repo inspector + actions
│       ├── timeline/   # cross-repo commit timeline
│       ├── settings/   # add/remove repos
│       ├── components/ # copy button, risk list, markdown view
│       └── lib/        # api client, theme + copy hooks
├── shared/             # types + Zod schemas imported by both
└── database/           # SQLite file lands here
```

---

## API overview

| Method | Endpoint                                | Purpose                          |
|--------|-----------------------------------------|----------------------------------|
| GET    | `/api/health`                           | server + LLM connectivity        |
| GET    | `/api/repos`                            | list tracked repos               |
| POST   | `/api/repos`                            | add a repo                       |
| PATCH  | `/api/repos/:id`                        | enable/disable / edit            |
| DELETE | `/api/repos/:id`                        | remove a repo                    |
| GET    | `/api/repos/:id/status`                 | `git status`                     |
| GET    | `/api/repos/:id/branches`               | branches                          |
| GET    | `/api/repos/:id/commits`                | recent commits                    |
| GET    | `/api/repos/:id/diff?range=`            | raw diff (`staged`/`unstaged`/hash/`A..B`) |
| GET    | `/api/repos/:id/risks?range=&locale=`   | localized heuristic risk report  |
| POST   | `/api/repos/:id/diff/summary`           | AI diff summary (`locale`: `en`/`vi`) |
| POST   | `/api/repos/:id/diff/pr`                | AI PR description (`locale`: `en`/`vi`) |
| POST   | `/api/repos/:id/diff/commit-msg`        | AI commit message                |
| GET    | `/api/repos/:id/recap`                  | "where I left off" recap         |
| GET    | `/api/commits`                          | cross-repo timeline (cached)     |
| POST   | `/api/repos/:id/rescan`                 | force a watcher poll             |

---

## Notes & limitations (weekend scope)

- The watcher uses **polling** (default 8s) with chokidar filesystem hints for fast feedback — robust across editors and platforms, though it does not stream live buffers.
- Diffs are truncated to `MAX_DIFF_CHARS` (default 20 000) before being sent to the model, to bound cost on large commits.
- AI results are cached in SQLite per `(repo, kind, localized scope)`; English can reuse legacy cache entries, while Vietnamese reports use their own cache keys. Pass `forceRefresh: true` (the "↻ Re-summarize" button) to regenerate.
- JSON output from the model is best-effort: the client strips fences and isolates the first `{…}` block.

## Future expansion

Architecture map (Mermaid), hot-file detection, weekly summary, release notes,
"continue where I left off" session memory — see `AI-PoweredGitChangeExplainer.md`.
