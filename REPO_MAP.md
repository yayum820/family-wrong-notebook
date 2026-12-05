# Repository Map (`family-wrong-notebook`)

Next.js 16 + React 19 + Prisma family smart wrong-notebook web app (OpenAI-compatible + Gemini).

## Key Locations
- Family AI workflows API: `src/app/api/family/route.ts`
- Model transport & JSON parsing: `src/lib/family-ai.ts` (`familyAI`, `parseAIJson`)
- Input/output Zod schemas: `src/lib/family-validation.ts`
- Deterministic AI policy checker: `src/lib/family-eval-checker.ts`
- Unit & integration tests: `src/__tests__/unit/`, `src/__tests__/integration/`

## Commands
- AI unit & eval suite: `npx vitest run src/__tests__/unit/family-ai.test.ts src/__tests__/unit/family-ai-evals.test.ts src/__tests__/unit/family.test.ts`
- Lint: `npm run lint`

## Guardrails
- All structured AI outputs (OCR, review card, exercise, grading) must pass Zod + policy checker.
- Local text model must never receive images or run structured OCR/grading.
- Never assert "粗心"/"马虎" without observable evidence; mark uncertain cases as `pending` / `待确认`.
- Never leak internal prompt/schema field names to student-facing text.
