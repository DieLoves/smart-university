# План: копирование теста в группы

Спецификация: `docs/specs/2026-12-12-copy-exam-to-groups.md`. Статус: выполнен 2026-12-12.

## Задача 1. БД
- [x] `tests/db/exams.test.ts`, describe «sp_copy_exam (0019)»: копия черновика (параметры, вопросы, ответы,
      автор, published_at NULL); копия опубликованного публикуется; чужой курс → SU_NOT_COURSE_TEACHER и ни одной
      копии; тот же курс → SU_FORBIDDEN; чужой исходный тест → SU_NOT_COURSE_TEACHER; пустой список → SU_FORBIDDEN. RED.
- [x] `prisma/migrations/0019_copy_exam/migration.sql`; `bun run db:migrate`; GREEN; `migrate diff` пусто; коммит.

## Задача 2. Сервер и интерфейс
- [x] `tests/server/exams-teacher.test.ts`: `copyExamAction` создаёт копии, `listCopyTargets` — свои курсы без
      исходного, сначала тот же семестр и дисциплина; схема `copyExamSchema` (строка id через запятую). RED.
- [x] `schemas.ts` (`copyExamSchema`), `service.ts` (`copyExam`), `actions.ts` (`copyExamAction`),
      `queries.ts` (`listCopyTargets`); `[id]/copy-dialog.tsx`, кнопка в `[id]/page.tsx`. GREEN, typecheck, lint; коммит.

## Задача 3. e2e и документы
- [x] `e2e/teacher-exams.spec.ts`: копирование в группу, копия в списке тестов.
- [x] Руководство пользователя §3.4, отчёт о тестировании, скриншот диалога; полный `bun run test`; коммит.
