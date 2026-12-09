# F02. Карточка студента

> Выдано: 2026-12-01 · **Дата страховки: 2026-12-06** · Оценка: 3–4 часа
> Как сдавать и что я проверяю — в [README](README.md).

## Цель

Сделать страницу `/admin/students/[id]`: шапку студента, три вкладки («Данные», «Успеваемость»,
«История») и кнопки действий: перевести в группу, изменить статус, отправить в архив и восстановить.
Это самое большое из заданий: здесь вы впервые соберёте страницу из нескольких частей, а набор
кнопок будет зависеть от состояния студента. Сервер готов и покрыт тестами. По пути вы повторите
`Tabs`, передачу данных из серверного компонента в клиентские через props, действия со скрытыми
полями и условный интерфейс.

## Файлы, которые вы меняете

Всё в папке `src/app/(app)/admin/students/[id]/`, плюс один тест.

| Файл | Что в нём |
|---|---|
| `student-card-view.tsx` | **уже есть, сейчас заглушка** `<TaskStub id="F02" embedded />`. Замените шапкой и вкладками. |
| `student-actions.tsx` | **новый**: кнопки действий по состоянию студента и подтверждения архива / восстановления. |
| `transfer-dialog.tsx` | **новый**: диалог «Перевести в группу». |
| `status-dialog.tsx` | **новый**: диалог «Изменить статус». |
| `e2e/admin-student-card.spec.ts` | **новый**: e2e-тест карточки (по образцу `e2e/admin-structure.spec.ts`). |

Для кнопки «Изменить» можно взять готовый `../student-dialog.tsx` (он умеет менять студента, если
передать ему `student`). `page.tsx` и `not-found.tsx` не трогайте: страница уже читает данные и
отдаёт их вашему блоку.

```tsx
// [id]/page.tsx (готово)
const card = await getStudentCard(id);   // нет такого студента → notFound()
const groups = await listGroupsForSelect();
<StudentCardView card={card} groups={groups} />
```

## Что уже готово на сервере

Всё в `src/server/students/`. Не меняйте эти файлы: если чего-то не хватает, напишите мне.

**Данные** (`queries.ts`, тип `StudentCard`):

```ts
type StudentCard = {
  card: {
    studentId: number; fullName: string; cardNo: string;
    groupId: number; groupName: string; specialtyName: string;
    facultyId: number; facultyName: string;
    status: "studying" | "academic_leave" | "expelled" | "graduated";
    admissionYear: number;
    isArchived: boolean; archivedAt: Date | null;
    birthDate: Date; phone: string; email: string;
    lastName: string; firstName: string; middleName: string | null; // для «Изменить»
  };
  gpa: number | null;                       // средний балл; null — оценок ещё нет
  performance: {                            // по строке на курс
    courseId: number; subjectName: string;
    avgGrade: number | null; attendancePercent: number | null; finalGrade: number | null;
  }[];
  debts: { subjectName: string; reason: "low_grade" | "low_attendance" | "exam_failed" }[];
  history: { at: Date; kind: "status" | "group" | "archive"; text: string }[]; // новые сверху
};
```

`groups` — это `{ id: number; name: string; facultyId: number }[]`, все группы по названию.
Подписи статусов — `STUDENT_STATUSES` из `src/server/students/schemas.ts`. Текст строки истории
(`text`) уже готов: «Перевод: ИВТ-21 → ПИ-22», «Статус: Учится → Академ. отпуск», «Отправлен в
архив», «Восстановлен из архива».

**Server Actions** (`actions.ts`), все с сигнатурой для `useActionState` и общим `FormState`
(`ok`, `message`, `fieldErrors`) из `src/server/forms.ts`:

```ts
archiveStudentAction(prev: FormState, formData: FormData): Promise<FormState>
restoreStudentAction(prev: FormState, formData: FormData): Promise<FormState>
transferStudentAction(prev: FormState, formData: FormData): Promise<FormState>
setStudentStatusAction(prev: FormState, formData: FormData): Promise<FormState>
```

| Действие | Ждёт поля (`name` у инпутов) | Возвращает |
|---|---|---|
| `archiveStudentAction` | `id` | `{ ok: true, message: "Студент отправлен в архив" }`; студент уже в архиве (устаревшая карточка) → `message` «студент уже в архиве» |
| `restoreStudentAction` | `id` | `"Студент восстановлен"`; студент не в архиве → `message` «студент не в архиве, восстанавливать нечего» |
| `transferStudentAction` | `id`, `groupId` | `"Студент переведён"`; без группы → `fieldErrors.groupId` = `["Выберите группу"]` (массив, показывайте `[0]`); та же группа → `message` «студент уже состоит в этой группе»; студент в архиве → `message` «студент в архиве, сначала восстановите студента» |
| `setStudentStatusAction` | `id`, `status` (`studying` / `academic_leave` / `expelled` / `graduated`) | `"Статус изменён"`; неверное значение → `fieldErrors.status` = `["Выберите статус"]` (массив, показывайте `[0]`); студент в архиве → `message` «Сначала восстановите студента» |

Тексты отказов «студент уже состоит в этой группе» и «студент в архиве, сначала восстановите
студента» приходят из самой базы данных (процедуры `sp_transfer_student` и др.), поэтому начинаются с
маленькой буквы. Правила не переписывайте на клиенте: покажите текст как есть, как это делает
`FormDialog`. Без `id` любое действие вернёт `fieldErrors.id` = `["Не выбран студент"]`. Видимого поля `id` нет: его ставит страница в скрытое поле, так что это бывает только при подмене формы. Достаточно общего `Alert` с `fieldErrors.id?.[0]`.

Меняет данные только администратор: это проверяют и `adminAction`, и база. После успеха обновляются
и список, и карточка, так что `router.refresh()` не нужен.

Даты: `formatDateTime` из `src/lib/format.ts` работает только на сервере (часовой пояс из `APP_TIMEZONE`),
поэтому форматируйте строки истории в серверном компоненте. Дату рождения показывайте в формате
«04.03.2006» (`birthDate` приходит как `Date` в UTC).

## Эталон

- `src/app/(app)/admin/students/page.tsx` и `student-dialog.tsx` — список студентов и диалог студента
  (режим «Изменить» уже готов; его `StudentFormData.birthDate` ждёт строку «2005-02-28»).
- `src/app/(app)/admin/structure/faculty-dialog.tsx` — диалог с формой и подсказками, `aria-describedby`.
- `src/components/common/confirm-action.tsx` — подтверждение действия (годится для «В архив» и
  «Восстановить», передайте `hidden={{ id: … }}`).
- `src/components/common/form-dialog.tsx` — `FormDialog`: `useActionState`, ошибка формы, тост и закрытие.
- `src/components/ui/tabs.tsx` — shadcn `Tabs` (на Base UI).
- `src/app/(app)/admin/teachers/[id]/page.tsx` — страница-карточка с секциями и `DataTable`.

Цвета только токенами (`text-muted-foreground`, `bg-secondary` …), весь текст по-русски.

## Критерии приёмки

- [ ] Шапка: ФИО, группа, статус бейджем и бейдж «В архиве», если студент в архиве.
- [ ] Вкладки «Данные» / «Успеваемость» / «История» (`Tabs`, с клавиатуры переключаются стрелками).
- [ ] «Данные»: № студбилета, группа, специальность, факультет, год поступления, дата рождения,
      телефон, e-mail; кнопка «Изменить» открывает готовый диалог студента.
- [ ] «Успеваемость»: средний балл (нет оценок — «—»), таблица курсов (дисциплина, средний балл,
      посещаемость %, итоговая) и долги бейджами с понятной причиной («Низкий балл», «Низкая
      посещаемость», «Экзамен не сдан»). Нет курсов или долгов — пустое состояние, а не пустая таблица.
- [ ] «История»: строки с датой и временем, новые сверху; пустая история — `EmptyState`.
- [ ] Кнопки зависят от состояния: у студента не в архиве — «Перевести в группу», «Изменить статус»,
      «В архив»; у архивного — **только** «Восстановить».
- [ ] В выборе группы при переводе **нет текущей группы**; не выбрав группу, отправить нельзя
      (ошибка `fieldErrors.groupId?.[0]` под полем).
- [ ] «В архив» и «Восстановить» спрашивают подтверждение.
- [ ] Отказы базы (та же группа, студент в архиве) показываются в окне текстом из `message`.
- [ ] После успеха окно закрывается, появляется тост, шапка и вкладки уже обновлены без перезагрузки.
- [ ] У каждого поля видимая подпись; у кнопок понятные названия; всё проходится клавиатурой
      (Tab, Enter, Esc, стрелки во вкладках).
- [ ] Аккуратно в светлой и тёмной теме и на ширине 390 px (кнопки действий переносятся, таблица
      курсов не ломает страницу).
- [ ] `e2e/admin-student-card.spec.ts`: открыть демо-студента из списка → пройти вкладки → перевести
      в другую группу и обратно (виден тост, в «Истории» появились две строки «Перевод») → отправить в
      архив → в списке без фильтра «Архив» студента нет → восстановить. Тест оставляет демо-данные
      такими, какими нашёл (студент снова в своей группе и не в архиве).
- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run e2e` — без ошибок.

## Тема для повторения

- **`Tabs` из shadcn.** Что такое `TabsList`, `TabsTrigger`, `TabsContent`; управляемые и неуправляемые
  вкладки; почему здесь хватает неуправляемых (`defaultValue`).
- **Данные от сервера к клиенту через props.** Серверный `student-card-view` получает `card`; в
  клиентские диалоги передавайте только то, что нужно им (id, список групп), а не всю карточку.
  Что нельзя передавать через границу (функции, классы), и почему `Date` лучше форматировать в
  серверном компоненте.
- **Действия со скрытыми полями.** `id` и `groupId` уходят в `FormData` через `<input type="hidden">`
  или `hidden` у `ConfirmAction`; зачем действию `id`, если страница «и так знает», какой это студент.
- **Условный интерфейс из состояния.** Набор кнопок считается из `card.isArchived`, а не хранится в
  `useState`: после действия сервер присылает новую карточку, и кнопки меняются сами.
- **Форматирование дат.** Почему `formatDateTime` и `APP_TIMEZONE` живут только на сервере.

## Подсказки

<details>
<summary>1. Как устроить файл</summary>

`student-card-view.tsx` остаётся серверным: он читает `card`, считает строки таблиц и форматирует
даты. Клиентскими нужны только диалоги и подтверждения, то есть `student-actions.tsx`,
`transfer-dialog.tsx` и `status-dialog.tsx` (в начале каждого `"use client"`). Шапка — `PageHeader`
из `src/components/common/page-header.tsx`: заголовок `h1` с ФИО, бейджи в `description`, кнопки в `actions`.
</details>

<details>
<summary>2. Вкладки</summary>

`<Tabs defaultValue="data">` → `<TabsList>` с тремя `<TabsTrigger value="…">` → три `<TabsContent value="…">`.
Содержимое вкладок можно собрать на сервере и положить внутрь: это обычные дочерние элементы.
</details>

<details>
<summary>3. Выбор группы без текущей</summary>

`groups.filter((g) => g.id !== card.card.groupId)` считается в `student-card-view.tsx` или в самом
диалоге. Сравнивайте по `id`, а не по названию. Выбранное значение `Select` уходит в форму только
вместе со скрытым полем `name="groupId"`: посмотрите, как это сделано в `student-dialog.tsx` для группы.
</details>

<details>
<summary>4. Архив и восстановление</summary>

Это не формы с полями, а подтверждения: `<ConfirmAction action={archiveStudentAction} hidden={{ id: String(card.card.studentId) }} … />`.
Для «Восстановить» то же с `restoreStudentAction`. Какую кнопку показывать, решает `card.card.isArchived`.
</details>

<details>
<summary>5. Бейджи долгов и пустые состояния</summary>

Причины приходят кодами (`low_grade` …). Подписи держите в объекте `Record<…, string>` рядом с
компонентом. Пустые состояния — `EmptyState` из `src/components/common/empty-state.tsx`.
</details>

<details>
<summary>6. Как написать e2e, не испортив демо-данные</summary>

Откройте список, найдите студента по номеру («SU-2026-10001»), перейдите по ссылке в строке. Переводите
в другую группу и сразу обратно, архивируйте и сразу восстанавливайте; запомните название исходной
группы до перевода. Кнопки ищите по ролям и видимым названиям, тост — `page.locator("[data-sonner-toast]")`.
Для «в списке без «Архива» нет» после архивации откройте `/admin/students?q=SU-2026-10001`.
</details>
