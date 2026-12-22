Update the project documentation to reflect the current state of the codebase.

Read these files to understand what has changed:
- `/Users/davidyoung/Projects/fantasy-sports/backend/cmd/api/main.go`
- `/Users/davidyoung/Projects/fantasy-sports/backend/internal/handlers/` (all files)
- `/Users/davidyoung/Projects/fantasy-sports/backend/migrations/` (all files)
- `/Users/davidyoung/Projects/fantasy-sports/frontend/src/App.tsx`
- `/Users/davidyoung/Projects/fantasy-sports/frontend/src/api/client.ts`
- `/Users/davidyoung/Projects/fantasy-sports/frontend/src/api/queryKeys.ts`
- `/Users/davidyoung/Projects/fantasy-sports/frontend/src/pages/` (all files)

Then update:
1. `/Users/davidyoung/Projects/fantasy-sports/docs/reference/` — the file for each area that changed (routes, backend, frontend, draft prep, data pipelines, native leagues). Update `CLAUDE.md` itself only for new env vars, commands every session needs, or rules, and keep it under about 150 lines
2. `/Users/davidyoung/.claude/projects/-Users-davidyoung-Projects-fantasy-sports/memory/project_fantasy_sports.md` — routes, handler table, page table, schema, known bugs, stubs

Be specific and accurate. Don't add speculative content — only document what actually exists in the code.
