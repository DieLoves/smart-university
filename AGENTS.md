<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Миграции Prisma

- SQL-слой (функции, триггеры, VIEW, индексы) пишется вручную в новых миграциях
  `prisma/migrations/NNNN_*/migration.sql`; старые миграции не редактируются.
- Каждый btree-индекс, созданный вручную, дублируется в `prisma/schema.prisma` как
  `@@index([...], map: "<имя индекса в БД>")`, иначе `prisma migrate diff` / `migrate dev --create-only`
  сгенерирует для него `DROP INDEX`.
- Индекс по выражению `students_fio_trgm_idx` (pg_trgm GIN) в схеме Prisma не выражается. Если в
  сгенерированной миграции появилась строка `DROP INDEX "students_fio_trgm_idx";`, её нужно удалить
  до применения.
- Проверка расхождений с мигрированной БД (должно быть пусто):
  `bunx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`.
