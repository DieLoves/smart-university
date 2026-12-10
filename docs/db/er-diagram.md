# ER-диаграмма Smart University

Диаграмма построена автоматически из `prisma/schema.prisma` (30 моделей Prisma = 30 таблиц; ещё одна
служебная таблица `_prisma_migrations` ведётся самим Prisma и в модель данных не входит). Подписи у
столбцов: `PK` — первичный ключ, `FK` — внешний ключ, `UK` — уникальный столбец. Составные и частичные
уникальные ограничения (например, `UNIQUE(student_id, course_id)`) перечислены в
[normalization.md](normalization.md) и видны в [schema.sql](schema.sql).

Готовый рисунок: [er-diagram.svg](er-diagram.svg) (открывать в браузере, масштабируется). Ниже тот же
граф в виде Mermaid — GitHub, GitLab и VS Code показывают его прямо в этом файле.

Обозначения связей: `||--o{` — «один ко многим» (обязательная связь со стороны родителя),
`|o--o{` — необязательный родитель (FK допускает NULL), `||--o|` — «один к одному».

```mermaid
erDiagram
    roles {
        int id PK
        text code UK
        text name
    }
    users {
        int id PK
        text email UK
        text password_hash
        int role_id FK
        text status
        text display_name
        text pending_card_no
        timestamptz created_at
        timestamptz updated_at
    }
    sessions {
        int id PK
        text token_hash UK
        int user_id FK
        timestamptz expires_at
        text ip
        text user_agent
        timestamptz created_at
    }
    login_history {
        int id PK
        int user_id FK
        text email_attempted
        bool success
        text reason
        text ip
        text user_agent
        timestamptz created_at
    }
    password_resets {
        int id PK
        int user_id FK
        text token_hash UK
        timestamptz expires_at
        timestamptz used_at
        timestamptz created_at
    }
    faculties {
        int id PK
        text name UK
        text code UK
    }
    specialties {
        int id PK
        int faculty_id FK
        text name
        text code UK
    }
    groups {
        int id PK
        int specialty_id FK
        text name UK
        int admission_year
    }
    students {
        int id PK
        int user_id FK,UK
        int group_id FK
        text last_name
        text first_name
        text middle_name
        date birth_date
        text phone
        text email
        text card_no UK
        int admission_year
        text status
        timestamptz archived_at
        timestamptz created_at
        timestamptz updated_at
    }
    student_status_history {
        int id PK
        int student_id FK
        text old_status
        text new_status
        int changed_by FK
        timestamptz changed_at
    }
    teachers {
        int id PK
        int user_id FK,UK
        text last_name
        text first_name
        text middle_name
        text phone
        text email UK
        text department
        text position
        text db_login UK
    }
    subjects {
        int id PK
        text name UK
        text code UK
        int credits
        int hours
    }
    academic_periods {
        int id PK
        int year_start
        text term
        date starts_on
        date ends_on
    }
    curricula {
        int id PK
        int specialty_id FK
        int semester_no
    }
    curriculum_subjects {
        int id PK
        int curriculum_id FK
        int subject_id FK
        int hours
        int credits
        text control_form
    }
    teacher_subjects {
        int id PK
        int teacher_id FK
        int subject_id FK
        int group_id FK
        int period_id FK
        int hours
    }
    enrollments {
        int id PK
        int student_id FK
        int course_id FK
        text status
        timestamptz enrolled_at
    }
    classrooms {
        int id PK
        text name UK
        text building
        int capacity
    }
    schedule {
        int id PK
        int course_id FK
        int classroom_id FK
        timestamptz starts_at
        timestamptz ends_at
        text topic
    }
    attendance {
        int id PK
        int lesson_id FK
        int student_id FK
        text status
        text comment
    }
    grades {
        int id PK
        int course_id FK
        int student_id FK
        int lesson_id FK
        text kind
        int value
        text comment
        int exam_result_id FK
        int created_by FK
        timestamptz created_at
        timestamptz updated_at
    }
    grade_history {
        int id PK
        int grade_id
        int student_id FK
        int course_id FK
        text operation
        int old_value
        int new_value
        text old_comment
        text new_comment
        int changed_by FK
        timestamptz changed_at
    }
    exams {
        int id PK
        int course_id FK
        text kind
        text title
        text description
        timestamptz opens_at
        timestamptz closes_at
        int duration_min
        int max_attempts
        int pass_percent
        timestamptz published_at
        int created_by FK
        timestamptz created_at
    }
    questions {
        int id PK
        int exam_id FK
        text text
        text type
        int points
        int position
    }
    answers {
        int id PK
        int question_id FK
        text text
        bool is_correct
        int position
    }
    exam_results {
        int id PK
        int exam_id FK
        int student_id FK
        int attempt_no
        timestamptz started_at
        timestamptz deadline_at
        timestamptz finished_at
        text status
        numeric score_percent
        bool passed
    }
    exam_result_answers {
        int id PK
        int result_id FK
        int question_id FK
        int answer_id FK
    }
    notifications {
        int id PK
        int recipient_user_id FK
        int sender_user_id FK
        text kind
        text title
        text body
        timestamptz read_at
        timestamptz created_at
    }
    audit_logs {
        int id PK
        int actor_user_id FK
        text db_user
        text table_name
        text operation
        int record_id
        jsonb old_data
        jsonb new_data
        timestamptz created_at
    }
    settings {
        text key PK
        text value
    }
    roles ||--o{ users : "role_id"
    users ||--o{ sessions : "user_id"
    users o|--o{ login_history : "user_id"
    users ||--o{ password_resets : "user_id"
    faculties ||--o{ specialties : "faculty_id"
    specialties ||--o{ groups : "specialty_id"
    users o|--o| students : "user_id"
    groups ||--o{ students : "group_id"
    students ||--o{ student_status_history : "student_id"
    users o|--o{ student_status_history : "changed_by"
    users o|--o| teachers : "user_id"
    specialties ||--o{ curricula : "specialty_id"
    curricula ||--o{ curriculum_subjects : "curriculum_id"
    subjects ||--o{ curriculum_subjects : "subject_id"
    teachers ||--o{ teacher_subjects : "teacher_id"
    subjects ||--o{ teacher_subjects : "subject_id"
    groups ||--o{ teacher_subjects : "group_id"
    academic_periods ||--o{ teacher_subjects : "period_id"
    students ||--o{ enrollments : "student_id"
    teacher_subjects ||--o{ enrollments : "course_id"
    teacher_subjects ||--o{ schedule : "course_id"
    classrooms ||--o{ schedule : "classroom_id"
    schedule ||--o{ attendance : "lesson_id"
    students ||--o{ attendance : "student_id"
    teacher_subjects ||--o{ grades : "course_id"
    students ||--o{ grades : "student_id"
    schedule o|--o{ grades : "lesson_id"
    exam_results o|--o{ grades : "exam_result_id"
    users ||--o{ grades : "created_by"
    students ||--o{ grade_history : "student_id"
    teacher_subjects ||--o{ grade_history : "course_id"
    users o|--o{ grade_history : "changed_by"
    teacher_subjects ||--o{ exams : "course_id"
    users ||--o{ exams : "created_by"
    exams ||--o{ questions : "exam_id"
    questions ||--o{ answers : "question_id"
    exams ||--o{ exam_results : "exam_id"
    students ||--o{ exam_results : "student_id"
    exam_results ||--o{ exam_result_answers : "result_id"
    questions ||--o{ exam_result_answers : "question_id"
    answers ||--o{ exam_result_answers : "answer_id,question_id"
    users ||--o{ notifications : "recipient_user_id"
    users o|--o{ notifications : "sender_user_id"
    users o|--o{ audit_logs : "actor_user_id"
```

## Группы таблиц

| Группа | Таблицы |
|---|---|
| Учётные записи и безопасность | `roles`, `users`, `sessions`, `login_history`, `password_resets` |
| Организационная структура | `faculties`, `specialties`, `groups`, `teachers`, `students`, `student_status_history` |
| Учебный план | `subjects`, `academic_periods`, `curricula`, `curriculum_subjects`, `teacher_subjects` («курс»), `enrollments` |
| Расписание и журнал | `classrooms`, `schedule` (занятия), `attendance`, `grades`, `grade_history` |
| Тесты и экзамены | `exams`, `questions`, `answers`, `exam_results` (попытки), `exam_result_answers` |
| Служебные | `notifications`, `audit_logs`, `settings` |

Соответствие минимальному списку ТЗ §5: `Users`→`users`, `Roles`→`roles`, `Students`→`students`,
`Teachers`→`teachers`, `Faculties`→`faculties`, `Specialties`→`specialties`, `Groups`→`groups`,
`Subjects`→`subjects`, `Classrooms`→`classrooms`, `Schedule`→`schedule`, `Grades`→`grades`,
`Attendance`→`attendance`, `Exams`→`exams`, `Questions`→`questions`, `Answers`→`answers`,
`ExamResults`→`exam_results`, `Notifications`→`notifications`, `AuditLogs`→`audit_logs`,
`Enrollments`→`enrollments`, `TeacherSubjects`→`teacher_subjects`. Добавлено ещё 10 таблиц (см. выше).

## Связи (внешние ключи)

Всего 44 внешних ключей, кроме `grade_history.grade_id`: он намеренно без FK, чтобы история
оценки пережила удаление самой оценки.

| Родитель | Дочерняя таблица | Столбцы FK | Кратность | Связь |
|---|---|---|---|---|
| `roles` | `users` | `role_id` | 1 : N | обязательная |
| `users` | `sessions` | `user_id` | 1 : N | обязательная |
| `users` | `login_history` | `user_id` | 1 : N | необязательная |
| `users` | `password_resets` | `user_id` | 1 : N | обязательная |
| `faculties` | `specialties` | `faculty_id` | 1 : N | обязательная |
| `specialties` | `groups` | `specialty_id` | 1 : N | обязательная |
| `users` | `students` | `user_id` | 1 : 0..1 | необязательная |
| `groups` | `students` | `group_id` | 1 : N | обязательная |
| `students` | `student_status_history` | `student_id` | 1 : N | обязательная |
| `users` | `student_status_history` | `changed_by` | 1 : N | необязательная |
| `users` | `teachers` | `user_id` | 1 : 0..1 | необязательная |
| `specialties` | `curricula` | `specialty_id` | 1 : N | обязательная |
| `curricula` | `curriculum_subjects` | `curriculum_id` | 1 : N | обязательная |
| `subjects` | `curriculum_subjects` | `subject_id` | 1 : N | обязательная |
| `teachers` | `teacher_subjects` | `teacher_id` | 1 : N | обязательная |
| `subjects` | `teacher_subjects` | `subject_id` | 1 : N | обязательная |
| `groups` | `teacher_subjects` | `group_id` | 1 : N | обязательная |
| `academic_periods` | `teacher_subjects` | `period_id` | 1 : N | обязательная |
| `students` | `enrollments` | `student_id` | 1 : N | обязательная |
| `teacher_subjects` | `enrollments` | `course_id` | 1 : N | обязательная |
| `teacher_subjects` | `schedule` | `course_id` | 1 : N | обязательная |
| `classrooms` | `schedule` | `classroom_id` | 1 : N | обязательная |
| `schedule` | `attendance` | `lesson_id` | 1 : N | обязательная |
| `students` | `attendance` | `student_id` | 1 : N | обязательная |
| `teacher_subjects` | `grades` | `course_id` | 1 : N | обязательная |
| `students` | `grades` | `student_id` | 1 : N | обязательная |
| `schedule` | `grades` | `lesson_id` | 1 : N | необязательная |
| `exam_results` | `grades` | `exam_result_id` | 1 : N | необязательная |
| `users` | `grades` | `created_by` | 1 : N | обязательная |
| `students` | `grade_history` | `student_id` | 1 : N | обязательная |
| `teacher_subjects` | `grade_history` | `course_id` | 1 : N | обязательная |
| `users` | `grade_history` | `changed_by` | 1 : N | необязательная |
| `teacher_subjects` | `exams` | `course_id` | 1 : N | обязательная |
| `users` | `exams` | `created_by` | 1 : N | обязательная |
| `exams` | `questions` | `exam_id` | 1 : N | обязательная |
| `questions` | `answers` | `question_id` | 1 : N | обязательная |
| `exams` | `exam_results` | `exam_id` | 1 : N | обязательная |
| `students` | `exam_results` | `student_id` | 1 : N | обязательная |
| `exam_results` | `exam_result_answers` | `result_id` | 1 : N | обязательная |
| `questions` | `exam_result_answers` | `question_id` | 1 : N | обязательная |
| `answers` | `exam_result_answers` | `answer_id,question_id` | 1 : N | обязательная |
| `users` | `notifications` | `recipient_user_id` | 1 : N | обязательная |
| `users` | `notifications` | `sender_user_id` | 1 : N | необязательная |
| `users` | `audit_logs` | `actor_user_id` | 1 : N | необязательная |

## Как перегенерировать

Файл `er-diagram.svg` получен командой `bunx @mermaid-js/mermaid-cli -i er.mmd -o er-diagram.svg`
из того же Mermaid-текста (нужен Chromium; для Playwright-версии задайте `PUPPETEER_EXECUTABLE_PATH`).
