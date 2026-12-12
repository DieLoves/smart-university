# Каталог SQL-объектов

Все объекты ниже создаются миграциями `prisma/migrations/0001…0019` (SQL-слой пишется вручную) и
присутствуют в `docs/db/schema.sql` (выгрузка `pg_dump --schema-only` рабочей базы `smartuni`).
Цифры сняты с живой базы:

| Объект | Минимум по ТЗ | Есть |
|---|---|---|
| Таблицы | 20 | **30** (+ служебная `_prisma_migrations`) |
| Представления (VIEW) | 5 | **9** |
| Функции и процедуры | 5 | **18** вызываемых (15 функций + 3 процедуры) и ещё 26 триггерных функций |
| Триггеры | 5 | **51** (на 21 таблице) |
| Индексы | — | **96**, из них 31 первичный ключ, остальные уникальные, обычные, частичные и GIN |
| CHECK-ограничения | — | **33** |

Бизнес-правило, нарушенное в БД, приходит в приложение как исключение вида
`SU_<КОД>: русский текст` (коды `SU_FORBIDDEN`, `SU_NOT_COURSE_TEACHER`, `SU_NOT_ENROLLED`,
`SU_SCHEDULE_TEACHER_BUSY` / `_ROOM_BUSY` / `_GROUP_BUSY`, `SU_EXAM_NOT_OPEN`, `SU_EXAM_CLOSED`,
`SU_EXAM_ATTEMPTS_EXCEEDED`). Приложение показывает этот текст пользователю как есть.

Кто выполняет действие, БД знает не из HTTP, а из `app.user_id`: приложение внутри каждой транзакции
вызывает `set_config('app.user_id', …, true)` (`withActor()` в `src/server/db.ts`), а функция
`fn_current_actor()` доверяет этому значению только логинам `su_app` и `su_owner`. Личные логины
преподавателей (`t_*`) сопоставляются с преподавателем по `teachers.db_login`, подменить себя они не
могут.

## 1. Представления (VIEW)

| VIEW | Что возвращает | Где используется |
|---|---|---|
| `v_student_card` | карточка студента с группой, специальностью, факультетом, статусом, признаком архива | список и карточка студента админа (`src/server/students/queries.ts`) |
| `v_student_performance` | по каждой записи студента на курс: средний балл, % посещаемости, итоговая оценка | вкладка «Успеваемость» карточки студента (`students/queries.ts`) |
| `v_student_rating` | рейтинг студентов по среднему баллу (`rank() OVER`), только обучающиеся и не в архиве | отчёт «Рейтинг» (`/admin/reports`, задача A3; в рабочем дереве на момент написания страницы ещё нет) |
| `v_top10_students` | 10 лучших студентов университета (задание повышенной сложности №7) | отчёт «Рейтинг» (A3); пример в `db/demo/05_load_test.sql` |
| `v_academic_debts` | академические задолженности: средний балл по курсу < 3,0, посещаемость < 50 %, провал закрытого экзамена (колонка `reason`) | кабинет студента, состав курса и журнал преподавателя, карточка студента (`dashboards.ts`, `student-grades.ts`, `journal/queries.ts`, `students/queries.ts`), отчёт «Неуспевающие» (A3) |
| `v_attendance_stats` | по каждому курсу: число занятий и % посещаемости группы | отчёт «Посещаемость» (A3) |
| `v_exam_results_summary` | по каждому тесту: студентов, попыток, средний балл, доля сдавших | результаты тестов преподавателя (`exams/queries.ts`), отчёт «Результаты экзаменов» (A3) |
| `v_schedule_full` | занятие с группой, дисциплиной, преподавателем и аудиторией (развёрнуто) | недельная сетка расписания админа, «Моё расписание», кабинет студента (`schedule/queries.ts`, `dashboards.ts`) |
| `v_teacher_load` | по преподавателю и семестру: курсов, групп, часов | карточка и список преподавателей (`teachers/queries.ts`), отчёт «Нагрузка» (A3) |
| `v_attempt_question_scores` | по каждой попытке и каждому вопросу её теста: баллы вопроса, верных вариантов, выбрано верных и неверных, балл за вопрос `points × max(0, верных − неверных) / число верных` (миграция 0018) | разбор результата у студента (`exams/student.ts`), сумма — в `fn_finalize_attempt` |

Права: роль `su_reader` читает **только** представления `v_*` (`db/admin/02_grants.sql`), к таблицам
доступа не имеет.

## 2. Функции

### 2.1. Расчёты и проверки (вызываются из запросов и других функций)

| Функция | Что делает | Где используется |
|---|---|---|
| `fn_student_gpa(student_id)` | средний балл студента по всем оценкам, округление до сотых | `v_student_rating`, триггер `low_gpa_notify`, кабинет и карточка студента |
| `fn_course_avg(student_id, course_id)` | средний балл студента по курсу | `v_academic_debts`, `v_student_performance`, журнал |
| `fn_attendance_percent(student_id, course_id)` | % посещаемости: (present + late) / (present + late + absent); `excused` в расчёт не входит; NULL, если отметок нет | `v_academic_debts`, `v_student_performance`, журнал, кабинет студента |
| `fn_exam_grade(score, pass_percent)` | перевод результата теста в оценку 2–5: ниже порога — 2, от 85 — 5, от 70 — 4, иначе 3 (`IMMUTABLE`) | движок экзаменов, `grade_check` |
| `fn_schedule_conflicts(from, to)` | список пересечений занятий в окне дат: пары (`lesson_id`, `other_lesson_id`) и вид конфликта — преподаватель, аудитория или группа | баннер конфликтов в расписании админа (`schedule/queries.ts`) |
| `fn_teacher_can_grade(user_id, course_id)` | `true`, если пользователь — преподаватель именно этого курса | все триггеры «только преподаватель курса» |
| `fn_current_actor()` | `users.id` действующего пользователя (см. выше) | все триггеры аудита и проверок |
| `fn_actor_role()` | код роли действующего пользователя (`admin` / `teacher` / `student`) | триггеры проверок |
| `fn_require_actor()` | возвращает актора или бросает `SU_FORBIDDEN`, если он не определён | триггеры проверок |
| `fn_require_admin()` | бросает `SU_FORBIDDEN`, если актор не администратор | `admin_only_write` |
| `fn_enroll_into_group_courses(student_id)` | записывает студента на все курсы его группы (идемпотентно, возвращает из `dropped`) | триггеры автозаписи; прямой вызов закрыт от `su_app` |

### 2.2. Движок экзаменов

| Объект | Что делает | Где используется |
|---|---|---|
| `sp_start_exam(exam_id)` → id попытки | начинает попытку: проверяет публикацию и окно `opens_at … closes_at`, запись студента на курс, лимит попыток; сначала лениво закрывает его просроченную попытку; повторный вызов при открытой попытке возвращает её же. Срок: `LEAST(now() + duration_min, closes_at)`. Блокировки `pg_advisory_xact_lock` исключают гонки с конструктором теста и двойным стартом | кнопка «Начать» (`exams/service.ts`, `student-actions.ts`) |
| `sp_finish_attempt(result_id)` → % | завершает попытку студента (или админа) и возвращает результат | кнопка «Завершить» (`exams/student.ts`) |
| `fn_finalize_attempt(result_id, now)` → % | сердце проверки: под `FOR UPDATE` считает баллы по `v_attempt_question_scores` (с 0018 — частичные баллы за вопрос с несколькими ответами; до 0018 вопрос засчитывался, только если выбран ровно набор правильных вариантов), ставит `finished` или `expired` (если срок прошёл — время завершения не позже дедлайна), `score_percent`, `passed`; для вида `exam` создаёт итоговую оценку в `grades` (только повышает) | `sp_finish_attempt`, `sp_start_exam`, `fn_close_expired_attempts`; внутренняя, `su_app` не вызывает напрямую |
| `sp_copy_exam(exam_id, course_ids[])` → id копий | копирует тест со всеми вопросами и вариантами в другие курсы: автор — актор, опубликованный исходник даёт опубликованные копии (через обычную проверку ключа); всё или ничего, права на курсы проверяет `exam_author_check` (миграция 0019) | «Копировать в группы» в конструкторе теста (`exams/service.ts`) |
| `fn_close_expired_attempts()` → число | закрывает все просроченные открытые попытки | кабинет студента и страницы тестов вызывают её при открытии (`dashboards.ts`, `student-grades.ts`, `exams/student.ts`) |

Контроль времени из ТЗ §4.6 держат два уровня: таймер на странице считается от `deadline_at` из БД, а
триггер `exam_answer_guard` отклоняет любое изменение ответа после дедлайна (`SU_EXAM_CLOSED`).

## 3. Процедуры (`CALL`)

| Процедура | Что делает | Где используется |
|---|---|---|
| `sp_archive_student(student_id)` | архивирует студента: `archived_at`, статус, записи на курсы → `archived`; повторное архивирование — понятный отказ | кнопка «В архив» (`students/service.ts`) |
| `sp_restore_student(student_id)` | возвращает студента из архива и восстанавливает записи на курсы группы | «Восстановить» (`students/service.ts`) |
| `sp_transfer_student(student_id, new_group_id)` | переводит в другую группу: закрывает записи старой группы, открывает записи новой | «Перевести в группу» (`students/service.ts`, диалог в `student-dialog.tsx`) |

Поля `archived_at` и `group_id` студента меняются **только** этими процедурами (триггер
`student_protected_fields`).

## 4. Триггеры (51 штука, 26 триггерных функций)

### 4.1. Аудит и история

| Триггер (функция) | Таблицы | Что делает |
|---|---|---|
| `trg_audit_*` (`audit_row`) | `users`, `students`, `teachers`, `grades`, `schedule`, `teacher_subjects`, `enrollments`, `attendance` (8 триггеров) | на INSERT/UPDATE/DELETE пишет в `audit_logs`: таблица, операция, id записи, JSON «было / стало» (без `password_hash`), актор приложения и пользователь СУБД. Записывать в журнал напрямую логины не могут |
| `trg_grade_history` (`grade_history_row`) | `grades` | снимок каждого изменения оценки в `grade_history`: старое и новое значение и комментарий, кто изменил, когда. Повторная запись того же значения историю не плодит |
| `trg_student_status_history` (`student_status_history_row`) | `students` | смена статуса обучения → `student_status_history` |
| `trg_*_updated_at` (`set_updated_at`) | `users`, `students`, `grades` | поддерживает `updated_at` |

### 4.2. Оценки и посещаемость

| Триггер | Таблица | Правило |
|---|---|---|
| `trg_grade_check` (`grade_check`) | `grades` | оценку ставит только преподаватель **этого курса** или админ (`SU_NOT_COURSE_TEACHER`); студент должен быть записан на курс (`SU_NOT_ENROLLED`, задание №4 повышенной сложности); нельзя перенести оценку на другой курс или другому студенту; автор оценки фиксируется; итоговая оценка за экзамен обязана соответствовать завершённой попытке |
| `trg_grade_delete_check` (`grade_delete_check`) | `grades` | удалять оценки может только преподаватель курса или админ |
| `trg_grade_exam_actor` (`grade_exam_actor_check`) | `grades` | оценку, созданную экзаменом, вручную меняет только преподаватель курса или админ |
| `trg_low_gpa_notify_ins/_upd` (`low_gpa_notify`) | `grades` | если средний балл упал ниже порога `settings.gpa_threshold` (3,0), студенту уходит уведомление «Низкий средний балл», не чаще раза в 24 часа; правка комментария без смены значения не срабатывает (задание №1) |
| `trg_attendance_check` / `trg_attendance_delete_check` | `attendance` | отмечать и удалять отметки может только преподаватель курса или админ; студент должен быть записан на курс; отметку нельзя перенести на другое занятие или другому студенту |

### 4.3. Расписание

| Триггер | Таблица | Правило |
|---|---|---|
| `trg_schedule_conflict` (`trg_schedule_conflict_fn`) | `schedule` | перед сохранением занятия проверяет пересечение по времени с занятиями того же преподавателя, той же аудитории и той же группы: `SU_SCHEDULE_TEACHER_BUSY`, `SU_SCHEDULE_ROOM_BUSY`, `SU_SCHEDULE_GROUP_BUSY`; в тексте — какое именно занятие мешает (ТЗ §4.8, задание №5) |
| `trg_schedule_access_guard` (`schedule_write_guard`) | `schedule` | добавлять, удалять и переносить занятия может только админ; преподаватель — только менять тему своего занятия; занятие с отметками или оценками удалить нельзя |
| `trg_lesson_course_locked` (`lesson_course_locked`) | `schedule` | нельзя перенести занятие на другой курс, если по нему уже есть отметки посещаемости или оценки |
| `trg_course_assignment` (`course_assignment_check`) | `teacher_subjects` | у назначения нельзя менять группу, дисциплину и семестр; при замене преподавателя проверяется, что новый не занят в уже стоящих занятиях курса |

### 4.4. Студенты, записи на курсы, назначения

| Триггер | Таблица | Правило |
|---|---|---|
| `trg_student_auto_enroll`, `trg_student_auto_enroll_group` (`student_auto_enroll`) | `students` | новый студент (и студент, сменивший группу) автоматически записывается на курсы своей группы |
| `trg_course_auto_enroll` (`course_auto_enroll`) | `teacher_subjects` | новый курс автоматически записывает всех обучающихся студентов группы |
| `trg_student_status_enrollment` (`student_status_enrollment`) | `students` | отчисление/академический отпуск закрывает действующие записи (`dropped`), возвращение в статус «Обучается» — восстанавливает |
| `trg_student_protected_fields`, `trg_student_protected_insert` (`student_protected_fields`) | `students` | архив и группа меняются только процедурами `sp_*` (прямой `UPDATE` под приложением — `SU_FORBIDDEN`) |

### 4.5. Тесты и экзамены

| Триггер | Таблицы | Правило |
|---|---|---|
| `trg_exam_author_check`, `trg_question_author_check`, `trg_answer_author_check` (`exam_author_check`) | `exams`, `questions`, `answers` | тест составляет только преподаватель курса или админ; нельзя публиковать тест без вопросов, без верного ответа или (для вопроса «один вариант») не с ровно одним верным; после первой попытки ключ и параметры заморожены; у опубликованного теста вопросы и ответы менять нельзя — сначала снять с публикации (миграция 0015) |
| `trg_exam_answer_guard` (`exam_answer_guard`) | `exam_result_answers` | отвечать может только студент, начавший попытку; после дедлайна или завершения — `SU_EXAM_CLOSED`; в вопросе «один вариант» нельзя выбрать два ответа |

### 4.6. Учётные записи и справочники

| Триггер | Таблицы | Правило |
|---|---|---|
| `trg_user_role_status_insert/_update` (`user_role_status_guard`) | `users` | роль и статус учётной записи задаёт только админ; единственное исключение — самостоятельная регистрация (`pending`, роль студент или преподаватель) |
| `trg_user_self_block` (`user_self_block_guard`) | `users` | админ не может заблокировать сам себя или перевести себя в любой статус, кроме «активна» (миграция 0017) |
| `trg_user_activation_card` (`user_activation_card_guard`) | `users` | ожидающую учётную запись (`pending`) нельзя активировать, пока к ней не привязана карточка студента или преподавателя (миграция 0017); правило действует для всех логинов, кроме владельца `su_owner` |
| `trg_user_blocked_drop_sessions` (`user_blocked_drop_sessions`) | `users` | при блокировке все сессии пользователя удаляются, вход прекращается сразу |
| `trg_notification_guard` (`notification_guard`) | `notifications` | админ шлёт кому угодно; преподаватель — только студентам своих курсов; получатель может лишь отметить своё уведомление прочитанным |
| `trg_admin_only_*` (`admin_only_write`) | `faculties`, `specialties`, `groups`, `students`, `teachers`, `subjects`, `classrooms`, `curricula`, `curriculum_subjects`, `academic_periods`, `teacher_subjects` | справочники и карточки людей меняет только админ: любой другой актор получает «изменять справочники может только администратор». Триггер срабатывает для всех логинов, кроме владельца `su_owner` (им работают миграции и seed) |

## 5. Индексы

Кроме первичных ключей (31) и уникальных ограничений (код роли, e-mail, № студбилета, `UNIQUE(student_id, course_id)` и др.), созданы индексы под реальные запросы приложения. Индексы по внешним ключам
нужны для JOIN и для проверок при `DELETE` родителя.

| Индекс | Таблица и столбцы | Какой запрос ускоряет |
|---|---|---|
| `students_fio_trgm_idx` (GIN, `pg_trgm`) | `students`, выражение `last_name ‖ ' ' ‖ first_name ‖ ' ' ‖ coalesce(middle_name,'')` | поиск по ФИО «содержит» (`ILIKE '%иванов%'`): 0,25 мс против 25,8 мс при чтении всей таблицы |
| `grades_student_id_course_id_idx` | `grades (student_id, course_id)` | `fn_student_gpa`, `fn_course_avg`, оценки студента по курсу: 0,07 мс против 14,5 мс |
| `grades_final_unique` (частичный уникальный) | `grades (student_id, course_id) WHERE kind='final'` | не более одной итоговой оценки по курсу |
| `grades_lesson_current_unique` (частичный уникальный) | `grades (lesson_id, student_id) WHERE kind='current' AND lesson_id IS NOT NULL` | не более одной текущей оценки за занятие, ячейка журнала |
| `schedule_starts_at_idx`, `schedule_classroom_id_starts_at_idx`, `schedule_course_id_idx` | `schedule` | неделя расписания, проверка занятости аудитории, занятия курса |
| `attendance_student_id_idx` | `attendance (student_id)` | `fn_attendance_percent`: 0,2 мс против 29 мс |
| `login_history_user_id_created_at_idx` | `login_history (user_id, created_at)` | история входов пользователя |
| `audit_logs_created_at_idx`, `audit_logs_actor_user_id_idx` | `audit_logs` | журнал действий по времени и по автору |
| `enrollments_course_id_idx`, `teacher_subjects_*_idx`, `exams_*_idx`, `questions_exam_id_idx`, `answers_question_id_idx`, `exam_results_student_id_idx`, `exam_result_answers_*_idx` и др. | по внешним ключам | JOIN-ы курсов, состава курса, тестов, попыток |
| `students_group_id_idx`, `groups_specialty_id_idx`, `specialties_faculty_id_idx` | структура | выбор по цепочке факультет → специальность → группа → студент |

Каждый ручной btree-индекс продублирован в `prisma/schema.prisma` через `@@index(…, map: "…")`
(иначе `prisma migrate diff` попытается его удалить). Индекс по выражению `students_fio_trgm_idx`
в схеме Prisma не выражается и существует только в SQL-миграции; сравнение с базой
(`bunx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`)
должно быть пустым.

Подробный анализ планов выполнения `EXPLAIN (ANALYZE)` до и после индексов — в
`docs/db/demo-output/04_explain.txt` (см. [testing-report.md](../testing-report.md), раздел 5).

## 6. Расширения и роли

* Расширение `pg_trgm` (триграммы) — под поиск по ФИО.
* Роли СУБД `su_owner`, `su_app`, `su_admin`, `su_teacher` (группа), `su_reader`, логины `t_demo1`,
  `t_demo2` — подробно в [admin-guide.md](../admin-guide.md), раздел «Роли СУБД».
