# Нормализация и ограничения целостности

Структура: 30 таблиц, приведены к третьей нормальной форме (3НФ). Схема описана в
`prisma/schema.prisma`, ограничения `CHECK` и частичные индексы — в SQL-миграциях
`prisma/migrations/`, итоговый DDL — в [schema.sql](schema.sql), диаграмма — в [er-diagram.md](er-diagram.md).

## 1. Как получена 3НФ

* **1НФ.** Все столбцы атомарны: ФИО хранится тремя столбцами (`last_name`, `first_name`,
  `middle_name`), нет списков и повторяющихся групп. Варианты ответа вынесены в `answers`,
  выбранные студентом ответы — в `exam_result_answers`, а не в массив внутри вопроса. Единственные
  не атомарные поля — `audit_logs.old_data` и `new_data` (JSONB): это намеренный «снимок строки» для
  журнала, он не участвует в связях и не нормализуется.
* **2НФ.** Везде, где первичный ключ составной по смыслу (студент × курс, курс × занятие), он
  заменён суррогатным `id`, а естественная пара защищена `UNIQUE`. Неключевые столбцы зависят от
  всего ключа целиком: например, `enrollments` содержит только `status` и `enrolled_at`, а ФИО и название
  дисциплины берутся по ссылкам.
* **3НФ.** Неключевые столбцы не зависят друг от друга. Название факультета не дублируется в
  `students`: студент знает только `group_id`, а факультет достаётся цепочкой
  `groups → specialties → faculties` (так делает VIEW `v_student_card`). Имя дисциплины, преподавателя и
  аудитории не хранится в `schedule`, `grades` и `teacher_subjects`: только внешние ключи.

## 2. Принятые решения

1. **Сущность «курс» = `teacher_subjects`** (преподаватель × дисциплина × группа × семестр).
   Оценки, занятия, тесты и записи студентов ссылаются на `course_id`, а не на «преподаватель + дисциплина + группа» тремя
   столбцами. Это убирает транзитивные зависимости, а правило «одна дисциплина у группы в семестре — один
   преподаватель» выражено ограничением `UNIQUE(subject_id, group_id, period_id)`. Это и есть
   `TeacherSubjects` из списка ТЗ.
2. **Учебный план в двух таблицах.** `curricula` (специальность × номер семестра) и `curriculum_subjects`
   (дисциплина в плане: часы, кредиты, форма контроля). Часы и кредиты в `subjects` — справочные значения
   дисциплины по умолчанию, а в плане конкретной специальности они могут отличаться; поэтому это не
   дублирование, а разные факты.
3. **Семестры вынесены в `academic_periods`** (год + осень/весна, даты начала и конца), чтобы не хранить
   строкой «Осень 2026» в каждой записи.
4. **Один движок для тестов и экзаменов.** Таблица `exams` с признаком `kind` (`test` — мягкий, окно
   и лимит попыток можно не задавать; `exam` — строгий: окно, длительность и лимит обязательны, итог идёт
   в журнал как итоговая оценка). `exam_results` — это попытка, а не «результат»: у неё есть номер,
   `started_at`, `deadline_at` и статус.
5. **Составной внешний ключ `exam_result_answers (answer_id, question_id) → answers (id, question_id)`**
   гарантирует на уровне БД, что выбранный вариант принадлежит именно тому вопросу, который указан в
   строке. Для этого в `answers` добавлено `UNIQUE(id, question_id)`.
6. **Роль — справочник `roles`** (три записи: `admin`, `teacher`, `student`, `CHECK` на код), у
   пользователя ровно одна роль. Связь с карточкой: `students.user_id` и `teachers.user_id` — необязательные
   уникальные ссылки на `users`; студент или преподаватель может существовать без учётной записи
   (администратор вносит карточку, учётка приходит позже и привязывается при активации).
7. **История без внешнего ключа на оценку.** `grade_history.grade_id` не FK: история изменения
   оценки обязана пережить удаление самой оценки (кто и когда её удалил — тоже факт).
8. **Намеренная денормализация — только производные «снимки»**, которые нельзя восстановить задним числом:
   `exam_results.deadline_at` (срок фиксируется при старте попытки, иначе изменение длительности теста
   ретроактивно сдвинуло бы чужие попытки), `exam_results.score_percent` и `passed` (результат
   проверки, не пересчитывается при правке теста), `audit_logs` (старое и новое состояние строки).
   Средние баллы, проценты посещаемости, рейтинг и долги **не хранятся**: считаются функциями
   `fn_*` и представлениями `v_*`, чтобы не было рассинхронизации.
9. **Мягкое удаление студентов** (`students.archived_at`) вместо `DELETE`: у студента оценки,
   посещаемость и история, которые нельзя терять. Управляется процедурами `sp_archive_student`,
   `sp_restore_student` (ТЗ, задание №9).
10. **Настройки** (`settings`: порог среднего балла `gpa_threshold`, часовой пояс `timezone`) — таблица «ключ —
    значение», чтобы менять правила без миграции.
11. **Время хранится в `timestamptz`**, отображение — в часовом поясе `Asia/Almaty`; сетка пар из пяти
    пар по 90 минут живёт в приложении, в БД занятие — просто интервал `starts_at … ends_at`.

## 3. Таблицы, ключи и ограничения

Обозначения: **PK** — первичный ключ (везде `id serial`), **FK → таблица (действие при удалении)**:
`RESTRICT` — запретить, `CASCADE` — удалить вместе с родителем, `SET NULL` — обнулить ссылку.
`UNIQUE`, `CHECK` — ограничения; все `NOT NULL`, кроме столбцов, помеченных `NULL` или помеченных
знаком вопроса в схеме Prisma.

### Учётные записи и безопасность

| Таблица | Назначение | Ключи и связи | UNIQUE | CHECK и прочее |
|---|---|---|---|---|
| `roles` | справочник ролей | PK `id` | `code` | `code IN ('admin','teacher','student')` |
| `users` | учётные записи | FK `role_id → roles` (RESTRICT) | `email` | `email = lower(email)`; `status IN ('pending','active','blocked')`; пароль хранится как argon2id-хеш (`password_hash`) |
| `sessions` | сессии входа | FK `user_id → users` (CASCADE) | `token_hash` | в БД лежит хеш токена, не сам токен |
| `login_history` | попытки входа | FK `user_id → users` (SET NULL, `NULL` для неизвестного e-mail) | — | `success`, `reason`, `ip`, `user_agent` |
| `password_resets` | одноразовые ссылки сброса пароля | FK `user_id → users` (CASCADE) | `token_hash` | `expires_at`, `used_at` |

### Структура университета и люди

| Таблица | Назначение | Ключи и связи | UNIQUE | CHECK |
|---|---|---|---|---|
| `faculties` | факультеты | PK | `name`, `code` | — |
| `specialties` | специальности | FK `faculty_id → faculties` (RESTRICT) | `code` | — |
| `groups` | учебные группы | FK `specialty_id → specialties` (RESTRICT) | `name` | — |
| `students` | карточки студентов | FK `group_id → groups` (RESTRICT), `user_id → users` (SET NULL, `NULL`) | `card_no`, `user_id` | `status IN ('studying','academic_leave','expelled','graduated')`; `birth_date < CURRENT_DATE`; `archived_at` — мягкое удаление |
| `student_status_history` | история смены статуса обучения | FK `student_id → students` (CASCADE), `changed_by → users` (SET NULL) | — | пишется триггером |
| `teachers` | карточки преподавателей | FK `user_id → users` (SET NULL, `NULL`) | `email`, `user_id`, `db_login` | `db_login` — логин СУБД преподавателя, по нему БД определяет актора |

### Учебный процесс

| Таблица | Назначение | Ключи и связи | UNIQUE | CHECK |
|---|---|---|---|---|
| `subjects` | дисциплины | PK | `name`, `code` | `credits > 0`, `hours > 0` |
| `academic_periods` | семестры | PK | `(year_start, term)` | `term IN ('fall','spring')`, `ends_on > starts_on` |
| `curricula` | учебный план: специальность × семестр | FK `specialty_id → specialties` (RESTRICT) | `(specialty_id, semester_no)` | `semester_no BETWEEN 1 AND 8` |
| `curriculum_subjects` | дисциплины плана | FK `curriculum_id → curricula` (CASCADE), `subject_id → subjects` (RESTRICT) | `(curriculum_id, subject_id)` | `hours > 0`, `credits > 0`, форма контроля из списка («экзамен», «зачёт», «дифференцированный зачёт») |
| `teacher_subjects` | назначение = «курс» | FK `teacher_id → teachers`, `subject_id → subjects`, `group_id → groups`, `period_id → academic_periods` (все RESTRICT) | `(subject_id, group_id, period_id)` | `hours > 0` |
| `enrollments` | запись студента на курс | FK `student_id → students`, `course_id → teacher_subjects` (RESTRICT) | `(student_id, course_id)` | `status IN ('active','dropped','archived')` |

### Расписание и журнал

| Таблица | Назначение | Ключи и связи | UNIQUE и индексы | CHECK |
|---|---|---|---|---|
| `classrooms` | аудитории | PK | `name` | `capacity > 0` |
| `schedule` | занятия | FK `course_id → teacher_subjects`, `classroom_id → classrooms` (RESTRICT) | индексы по `starts_at`, `(classroom_id, starts_at)` | `ends_at > starts_at`; пересечения запрещает триггер |
| `attendance` | посещаемость | FK `lesson_id → schedule` (CASCADE), `student_id → students` (RESTRICT) | `(lesson_id, student_id)` | `status IN ('present','absent','late','excused')` |
| `grades` | оценки | FK `course_id`, `student_id`, `created_by` (RESTRICT), `lesson_id → schedule` (SET NULL), `exam_result_id → exam_results` (SET NULL) | частичные: итоговая оценка — одна на `(student_id, course_id)`; текущая — одна на `(lesson_id, student_id)` | `value BETWEEN 2 AND 5`; `kind IN ('current','control','final')` |
| `grade_history` | история изменения оценок | FK `student_id`, `course_id` (RESTRICT), `changed_by → users` (SET NULL); `grade_id` без FK | — | `operation IN ('INSERT','UPDATE','DELETE')` |

### Тесты и экзамены

| Таблица | Назначение | Ключи и связи | UNIQUE | CHECK |
|---|---|---|---|---|
| `exams` | тест или экзамен | FK `course_id → teacher_subjects`, `created_by → users` (RESTRICT) | — | `kind IN ('test','exam')`; `duration_min > 0`; `max_attempts > 0`; `pass_percent BETWEEN 0 AND 100`; `closes_at > opens_at`; для `exam` окно и лимит обязательны |
| `questions` | вопросы | FK `exam_id → exams` (CASCADE) | — | `type IN ('single','multiple')`; `points > 0` |
| `answers` | варианты ответов | FK `question_id → questions` (CASCADE) | `(id, question_id)` | `is_correct` |
| `exam_results` | попытки | FK `exam_id`, `student_id` (RESTRICT) | `(exam_id, student_id, attempt_no)` | `attempt_no > 0`; `score_percent BETWEEN 0 AND 100`; `status IN ('in_progress','finished','expired')` |
| `exam_result_answers` | выбранные ответы | FK `result_id → exam_results` (CASCADE), `question_id → questions` (RESTRICT), составной `(answer_id, question_id) → answers` (RESTRICT) | `(result_id, answer_id)` | — |

### Служебные

| Таблица | Назначение | Ключи и связи | Примечания |
|---|---|---|---|
| `notifications` | уведомления | FK `recipient_user_id → users` (CASCADE), `sender_user_id → users` (SET NULL) | `read_at` — прочитано |
| `audit_logs` | журнал действий | FK `actor_user_id → users` (SET NULL) | `operation IN ('INSERT','UPDATE','DELETE')`; `db_user` — логин СУБД; `old_data`, `new_data` — JSONB |
| `settings` | настройки | PK `key` (текст) | `gpa_threshold`, `timezone` |

## 4. Сводка по ограничениям

* Первичные ключи: 30 из 30 таблиц.
* Внешние ключи: 44 (+ `grade_history.grade_id` намеренно без FK). Дочерние записи без смысла
  (`sessions`, `password_resets`, `questions`, `answers`, `exam_result_answers`, `attendance`,
  `curriculum_subjects`, `student_status_history`, `notifications`) удаляются каскадно; всё, что
  защищает историю (студенты, оценки, курсы), — `RESTRICT`.
* `CHECK`: 33 ограничения (диапазоны оценок, статусы, даты, положительные значения, строгость экзамена).
* Частичные уникальные индексы: `grades_final_unique`, `grades_lesson_current_unique`.
* Бизнес-правила, которые не выражаются декларативно (пересечение занятий, право ставить оценку только
  своего курса, запись на дисциплину перед оценкой, закрытие попытки по времени), реализованы
  триггерами — см. [sql-objects.md](sql-objects.md).
* Проверка ограничений на живой базе: `db/demo/03_integrity.sql`, вывод — в
  [demo-output/03_integrity.txt](demo-output/03_integrity.txt).
