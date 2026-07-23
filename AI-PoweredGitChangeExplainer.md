# Weekend Project #1 – AI-Powered Git Change Explainer

**Category:** Daily software work & automation
**Estimated time:** 6–10 hours
**Difficulty:** ⭐⭐⭐☆☆ (Intermediate)

---

## The problem

During a normal workday you probably:

* Switch between multiple repositories.
* Review your own code after coming back from meetings.
* Need to explain changes in PRs.
* Return to a branch after several days.
* Ask AI "What changed?" before continuing.

Git already knows *what* changed, but not **why** it matters.

The idea is to build a local AI assistant that continuously understands your repositories and explains changes in natural language.

---

# The tool

> **git-sense**

A local desktop/web application that watches one or more Git repositories and automatically generates:

* commit summaries
* PR descriptions
* architectural impact
* files worth reviewing
* TODO detection
* release notes

Everything runs locally through Ollama or your preferred local LLM.

---

# Why this becomes genuinely useful

Instead of:

```
git diff
git log
git show
```

or asking Cursor repeatedly

> "Summarize what changed."

you simply open the dashboard and see:

```
Today

BP
---------
7 files changed

Main feature
-------------
Auction search pagination

Potential risks
----------------
- Query modified
- Cache invalidation
- New migration

Suggested tests
---------------
✓ search
✓ pagination
✓ sorting

Possible reviewer
-----------------
Backend engineer

Estimated complexity
--------------------
Medium
```

---

# Core features (Weekend Scope)

## 1. Repository watcher

Monitor multiple repositories.

```
~/projects/BP
~/projects/MyCar
~/projects/DR
```

Detect

* new commits
* branch switches
* staged changes

---

## 2. AI Diff Summary

Feed

```
git diff
```

to a local model.

Return

```
Summary

Files changed

Business impact

Potential bugs

Suggested tests
```

---

## 3. PR Description Generator

Generate Markdown.

Example

```
## Summary

Added pagination to Auction Setup.

## Why

Previous page loaded every vehicle.

## Changes

- Added pagination API
- Updated UI
- Optimized SQL

## Testing

- Existing auctions
- Empty state
- Filters
```

Copy with one click.

---

## 4. Risk Detector

Simple heuristics.

Example:

```
migration detected

schema.rb changed

Gemfile changed

Dockerfile changed

Terraform changed

Sidekiq worker changed
```

Highlight them.

---

## 5. AI Commit Message

Instead of

```
fix
```

Generate

```
Optimize Auction Setup page by introducing backend pagination
```

---

# Stretch goals

If you still have time.

---

### AI Code Timeline

```
Yesterday

Added cache

↓

Today

Removed cache

↓

Potential regression
```

---

### Hot File Detection

```
vehicle.rb

Modified 14 times this week

Potential refactor candidate
```

---

### Weekly Summary

```
Week Summary

42 commits

8 features

3 bug fixes

2 migrations

Most modified

auction.rb

Most active day

Thursday
```

---

### Architecture Map

Generate

```
Controller

↓

Service

↓

Model

↓

Job
```

using Mermaid diagrams.

---

### Release Notes

Automatically generate

```
Version 1.2

Added

Fixed

Changed

Removed
```

---

# Suggested stack

Backend

* Node.js
* TypeScript
* Express or Fastify

Git

* simple-git

Watcher

* chokidar

LLM

* Ollama
* GLM (via OpenAI-compatible API)
* Qwen3.5
* Gemma
* DeepSeek

Frontend

* React + Vite

or

* Vue 3

Database

SQLite

ORM

Prisma

UI

TailwindCSS

Markdown

react-markdown

---

# Suggested folder structure

```
git-sense/

backend/
    watcher/
    git/
    ai/
    prompts/
    api/

frontend/
    dashboard/
    timeline/
    repo/
    commit/
    settings/

shared/

database/
```

---

# Implementation roadmap

### Phase 1 (1–2 h)

* Create project
* Add repository configuration
* Connect to Ollama

---

### Phase 2 (2 h)

Implement

```
git diff

git log

git status
```

API.

---

### Phase 3 (2 h)

Create AI prompt

```
Summarize this diff.

Explain:

- purpose
- risk
- tests
- reviewer
```

---

### Phase 4 (2 h)

Dashboard

Cards

```
Repositories

Recent commits

Risks

Generated PR
```

---

### Phase 5 (1 h)

Add

Copy Markdown

Refresh

Dark mode

---

# Future expansion

This project can evolve into your personal engineering assistant.

Potential modules include:

* Jira ticket summarization
* GitHub/GitLab PR review assistant
* Rails migration analyzer
* Sidekiq job dependency graph
* AWS Terraform change impact analyzer
* ECS deployment checklist generator
* Codebase semantic search using embeddings
* AI-powered "continue where I left off" session summaries
* Local coding memory that tracks architectural decisions over time

