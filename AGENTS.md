# AGENTS.md — Repository Working Rules

Root instructions for AI agents and developers working in this repository.
They apply to all tasks; subagents and Agent Teams inherit them.

- `docs/` (when present) is the source of truth for the product and architecture; this file defines the working process.
- Changes to this file are a separate task and require agreement.
- Rules version: v4, 2026-12-02.

## 1. Plan Before Every Task

A task is ready to start when its goal, scope, public contracts, and acceptance criteria are clear, and its dependencies are identified. If something is missing, raise it before writing code instead of guessing.

Before any file changes:

1. **Goal** — what should change in the end, in one sentence.
2. **Steps** — 3–7 items; for a large task, milestones with completion criteria.
3. **Scope of changes** — which directories/projects will be touched and what is deliberately left alone.
4. **Verification** — the commands, tests, or manual scenario that prove completion.
5. **Risks and open questions** — resolve ambiguities before coding, not after.

Show the plan to the user before starting work and update it as you go. If the plan turns out to be wrong, stop, present a new one, and continue only after agreement. For a trivial edit (a typo, a single value), a 2–3 item plan is enough, but "plan first, act second" always applies.

## 2. Commits — Only After Approval

**Workflow:**

1. Show what changes: `git status --short` and `git diff --stat` (plus key diff hunks when needed).
2. Propose the commit subject and, if needed, the body.
3. Wait for an explicit "ok" / "commit".
4. Commit exactly what was shown. If anything changed after approval, show it again and ask again.

**Format** — Conventional Commits:

```
<type>(<scope>): <subject>

<body — why, not what>
```

- `type`: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `build`, `ci`, `perf`.
- `scope`: the affected area of the repository (for example `repo`, `docs`, `server`, `web`, `mobile`, `infra`, `ci`).
- `subject`: English, imperative mood, up to 72 characters, no trailing period.

**Rules:**

- One commit — one logical change; do not mix refactoring with a feature or fix.
- Stage only task-related files; do not touch other people's uncommitted changes.
- Never commit: secrets, `.env`, `node_modules`, build artifacts, local IDE files.
- Do not add AI/agent signatures, emojis, or `Co-authored-by` trailers unless explicitly requested.
- Do not commit "red": lint, typecheck, and tests for the touched code must pass — or explicitly explain why not.
- `--no-verify`, amending published commits, `force-push`, and history rewriting — only with explicit approval.
- Push, PR, and merge require separate approval (commit approval does not imply push approval).

## 3. Core Engineering Rules (Project-Agnostic)

- **Instruction priority:** system/developer > direct user instructions > this file > project docs. On conflict, do not choose silently — report it.
- **Simplicity (YAGNI):** the smallest solution that fits the task; no abstractions or "future infrastructure".
- **Read before you change:** existing code, tests, and docs take precedence over personal preferences; follow the local style.
- **Minimal diff:** no reformatting, renaming, or refactoring outside the task.
- **Naming:** files and directories kebab-case; types, interfaces, and components PascalCase; functions and variables camelCase; constants UPPER_SNAKE_CASE; database tables and columns snake_case (when applicable). One primary export per module where practical.
- **Comments:** comments explain why, not what. Public APIs of shared modules and published packages get a short TSDoc block. Delete commented-out code — git keeps the history.
- **Verify, don't assume:** "done" only after an actual run of lint/typecheck/tests or a manual scenario; list what you ran and the result. Never invent commands, APIs, or results.
- **Destructive operations require approval:** deletion, `git reset --hard`, `git clean`, history rewriting, `force-push`, `drop`/`truncate` — only with explicit permission; check the absolute path before deleting.
- **Do not swallow errors:** fail fast, no empty `catch`; a clear message for the user, details in the log.
- **Structured logging:** use the project's structured logger in application code; no `console.log`. Include request/user/entity context ids, choose levels deliberately, and never log secrets, tokens, or personal data.
- **Performance:** measure before optimizing. Do not add caching, indexes, or abstractions without a stated requirement or a profile that proves the need.
- **Task tracking:** do not leave `TODO` or `FIXME` without an owner and a concrete next step; prefer creating a task over a comment.
- **Leave it clean:** no temp files, debug output, commented-out code, or working-tree litter after the task.
- **Meta:** a new agreement becomes a line in this file; delete outdated rules instead of accumulating them.

## 4. Task Boundaries and Scope

- Do only what the task requires; incidental findings — a separate proposal or task, not "while I'm here".
- Do not change public contracts (API/protocol, database schema, configuration format) without agreement.
- Respect the agreed scope: features from the "out of scope" list require a separate task and estimate.
- Do not rewrite others' changes, style, or formatting outside the task area.

## 5. Dependencies and Stack

- The stack is defined by the project's README/docs. Do not introduce alternative frameworks, databases, or infrastructure without agreement.
- New dependencies are added only with justification (what they replace, why they are unavoidable). No libraries "just in case".
- Follow the project's package manager and its lockfile; do not mix package managers.
- Versions are pinned by the lockfile; major upgrades are a separate task.

## 6. Repository Structure and Boundaries

- The structure is defined by the README/docs; follow it.
- Projects are independent: do not import one project's source into another. Shared code is distributed as versioned packages or deliberately duplicated.
- Respect security boundaries: secrets and private data never reach the client; the server is authoritative where a client-server split exists.
- Boundaries are enforced by code review; add architecture tooling only when the project agrees to it.

## 7. Tests and Checks

- Every fix comes with a regression test that failed before the fix.
- Tests are deterministic: inject clocks and randomness, seed everything, no real network calls, no `sleep`, no dependence on wall-clock time or test order.
- If the project defines versioned rule sets, golden files, or fixtures, bump the version and add new fixtures; never edit existing ones.
- Before committing, run the project's `lint`, `typecheck`, and `test` scripts in every affected project; before a PR — the full run.
- Do not invent commands: while a project has no scaffold, report missing scripts instead of guessing them.
- The repository must not contain: `.only`/`.skip` without justification, commented-out code, debug `console.log`, dead code, or test branches in production code.

## 8. Data, Money, and Security

- Secrets — only in `.env` (mode 600) and CI secrets; keep `.env.example` in sync. Secrets never appear in code, the client, logs, or fixtures.
- If the project stores money or quantities, use integers, make operations transactional and idempotent; `float` for money is forbidden.
- SQL goes through the project's ORM when one is used; migrations are forward-only, never edit applied migrations.
- Dangerous actions (data deletion, migrations on a real database, CI/deploy/permission changes, sending data outside) — only after explicit approval.

## 9. UI and i18n

- Follow the component library agreed in the docs; no custom design systems.
- All user-facing strings live in the project's locale resources; hardcoded strings in components are forbidden. RU/EN support is required only where the project states it.
- Errors: a clear message for the user, technical details in the log.
- Client projects keep their own protocol/client layers; sharing only through versioned packages or deliberate duplication.

## 10. Documentation

- `docs/` (when present) is the source of truth: when behavior or architecture changes, update the relevant document.
- A significant technical decision — an ADR in the agreed location.
- Update README and instructions when commands, operations, or behavior change.

## 11. Communication and Reporting

- Reply in the user's language; code, identifiers, and branches in English.
- Do not present assumptions as facts: if you did not verify it, say so. Never fabricate test results, logs, or runs.
- When blocked — state exactly what you need (access, decision, clarification) and do not look for destructive workarounds.
- Address every review comment or decline it with a reason. Do not resolve a thread without a change or an answer, and re-request review after fixes.
- Batch non-blocking questions and ask them once; ask blocking questions immediately. Do not send status pings — report at milestones or when blocked.
- Task summary: what was done, how it was verified, what remains; name the remaining work explicitly if incomplete.

## 12. Definition of Done

A change is done when:

- [ ] It works end-to-end in the surfaces named by the task.
- [ ] The change is covered by tests (or the report explains why not).
- [ ] Errors are handled and logged; the user sees a clear message.
- [ ] No secrets or private data reach the client.
- [ ] All strings are in locale resources where the project is localized.
- [ ] README/instructions are updated if new operations appeared.
- [ ] Lint, typecheck, and tests are green.

## 13. Explicitly Forbidden

- Committing or pushing without approval.
- Bypassing checks: `--no-verify`, disabling lint, editing CI to get "green".
- Secrets in code, logs, tests, or fixtures.
- New dependencies or technologies "for the future" without agreement.
- Mass refactoring or reformatting of files outside the task.
- Implementing features from the "out of scope" list without a separate task and estimate.
