# План: частичные баллы и разбор результата

Спецификация: `docs/specs/2026-12-12-partial-credit-result.md`. Статус: выполнен 2026-12-12.

## Задача 1. БД: правило подсчёта
- [x] `tests/db/exams.test.ts`: переписать «partial selection scores zero» → 66.67 (2 верных из 2, выбран 1 →
      1 из 2 баллов + 1 = 2/3); «extra wrong answer» → 75 (выбраны все 3: (2−1)/2 → 0.5 + 1 = 1.5/2);
      новый тест «штраф не уводит вопрос ниже нуля» ([T,F,F], выбраны все → 0); новый тест представления
      `v_attempt_question_scores` (earned, answered, вопрос без ответа = 0). Прогнать — RED.
- [x] `prisma/migrations/0018_partial_credit/migration.sql`: VIEW, `CREATE OR REPLACE fn_finalize_attempt`
      (копия 0009, сумма из VIEW), пересчёт завершённых попыток тестов. `bun run db:migrate` на dev и тестовой БД.
- [x] GREEN; `migrate diff` пусто; коммит.

## Задача 2. Сервер + экран результата
- [x] `tests/server/exams-student.test.ts`: `getAttempt` у завершённой попытки отдаёт `earned` по вопросам и
      `maxPoints`; у идущей — `earned: null`. RED.
- [x] `src/server/exams/student.ts`: `AttemptQuestion.earned: number | null` из VIEW (только для закрытой попытки).
- [x] `attempt/[id]/page.tsx`: «Баллы X из Y», «Верно N из M вопросов[, частично K]», «Разбор по вопросам».
- [x] Подсказка в `question-editor.tsx` для типа «несколько ответов».
- [x] GREEN, typecheck, lint; коммит.

## Задача 3. e2e и документы
- [x] `e2e/student-exam.spec.ts`: «Баллы 4 из 5», «Верно 3 из 4 вопросов», строка разбора вопроса без ответа.
- [x] Руководство пользователя (правило подсчёта, разбор), отчёт о тестировании, скриншот `student-attempt.png`.
- [x] Полный `bun run test`, e2e студента; коммит.
