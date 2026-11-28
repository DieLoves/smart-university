# F04. Специальности и группы

> Выдано: 2026-11-28 · **Дата страховки: 2026-12-03** · Оценка: 2–3 часа
> Как сдавать и что я проверяю — в [README](README.md).

## Цель

Достроить страницу `/admin/structure`. Блок «Факультеты» уже готов, это эталон. Под ним ваш блок:
специальности каждого факультета с их группами и диалоги «Добавить / Изменить / Удалить» для
специальностей и групп. Сервер готов и покрыт тестами, ваша задача — интерфейс. По пути вы
повторите `Dialog` с `useActionState`, передачу данных из серверного компонента в клиентский
через props и то, почему после Server Action страница обновляется сама.

## Файлы, которые вы меняете

Всё в папке `src/app/(app)/admin/structure/`, плюс один тест.

| Файл | Что в нём |
|---|---|
| `specialties-section.tsx` | **уже есть, сейчас заглушка** `<TaskStub id="F04" embedded />`. Замените её блоком «Специальности и группы». |
| `specialty-dialog.tsx` | **новый**: диалог специальности (добавить / изменить) и кнопка удаления. |
| `group-dialog.tsx` | **новый**: то же для группы. |
| `e2e/admin-specialties-groups.spec.ts` | **новый**: e2e-тест вашего блока (по образцу `e2e/admin-structure.spec.ts`). |

`page.tsx`, `faculties-section.tsx` и `faculty-dialog.tsx` не трогайте: страница уже читает дерево
и отдаёт его вашему блоку.

```tsx
// page.tsx (готово)
const faculties = await getStructure();
<FacultiesSection faculties={faculties} />
<SpecialtiesSection faculties={faculties} />
```

## Что уже готово на сервере

Всё в `src/server/structure/`. Не меняйте эти файлы: если чего-то не хватает, напишите мне.

**Данные** (`queries.ts`). Страница передаёт вам `faculties: FacultyNode[]`, отсортированные по названию:

```ts
type FacultyNode = {
  id: number; name: string; code: string;
  specialties: {
    id: number; name: string; code: string;
    groups: { id: number; name: string; admissionYear: number; studentsCount: number }[];
  }[];
};
```

`studentsCount` — студенты группы **без архивных**. Других запросов вам не нужно: списки для
выбора факультета и специальности собираются из этого же дерева.

**Server Actions** (`actions.ts`), все с сигнатурой для `useActionState` и общим `FormState`
(`ok`, `message`, `fieldErrors`) из `src/server/forms.ts`:

```ts
saveSpecialtyAction(prev: FormState, formData: FormData): Promise<FormState>
deleteSpecialtyAction(prev: FormState, formData: FormData): Promise<FormState>
saveGroupAction(prev: FormState, formData: FormData): Promise<FormState>
deleteGroupAction(prev: FormState, formData: FormData): Promise<FormState>
```

| Действие | Ждёт поля (`name` у инпутов) | Возвращает |
|---|---|---|
| `saveSpecialtyAction` | `id` (скрытое, **только** при изменении), `facultyId`, `name`, `code` | успех: `{ ok: true, message: "Специальность добавлена" }` или `"Специальность сохранена"`; повтор кода → `fieldErrors.code` = «Специальность с таким кодом уже есть» |
| `deleteSpecialtyAction` | `id` | `"Специальность удалена"`; есть группы или учебные планы → `message` «Нельзя удалить: есть связанные записи» |
| `saveGroupAction` | `id` (скрытое, только при изменении), `specialtyId`, `name`, `admissionYear` | `"Группа добавлена"` / `"Группа сохранена"`; повтор названия → `fieldErrors.name` = «Группа с таким названием уже есть» |
| `deleteGroupAction` | `id` | `"Группа удалена"`; есть студенты (и архивные тоже) или курсы → `message` «Нельзя удалить: есть связанные записи» |

Нет поля `id` (или оно пустое) — запись создаётся, есть — изменяется.

**Схемы zod** (`schemas.ts`): `specialtySchema`, `groupSchema`, `deleteSchema`. Тексты ошибок
уже по-русски, на клиенте их не дублируйте:

- `facultyId` — «Выберите факультет»; `specialtyId` — «Выберите специальность»;
- `name` — «Укажите название», длина до 200 символов у специальности и до 50 у группы;
- `code` — «Укажите код», до 20 символов, сервер сам переводит его в верхний регистр;
- `admissionYear` — «Укажите год поступления», «Год поступления — от 2000 до <следующий год>».

Записывать может только администратор: это проверяет и `adminAction`, и триггер в БД. Ошибка
из базы приходит в `message`, общий диалог покажет её сам.

## Эталон

- `faculty-dialog.tsx` — **один компонент на «Добавить» и «Изменить»**: есть `faculty` — поля
  заполнены и в форме скрытый `id`, нет — пустая форма. Там же `DeleteFacultyButton` с
  `ConfirmAction`. Прокомментировано всё неочевидное: иконки-кнопки с `aria-label`, `defaultValue`,
  подсказка и ошибка в `aria-describedby`.
- `faculties-section.tsx` — серверный компонент блока: заголовок `h2`, кнопка «Добавить», данные
  в разметку, пустое состояние `EmptyState`.
- `src/components/common/form-dialog.tsx` — `FormDialog`: `useActionState`, общий `Alert` с ошибкой
  базы, фокус на первое неверное поле, тост и закрытие после успеха. Вы передаёте только поля.
- `src/components/common/confirm-action.tsx` — `ConfirmAction` для удаления: скрытый `id`,
  ошибка прямо в окне.
- `e2e/admin-structure.spec.ts` — e2e факультетов: создать → тост → переименовать → дубль кода →
  удалить; удаление непустого.

## Компоненты

- Из `src/components/common`: `FormDialog`, `ConfirmAction`, `EmptyState`, `DataTable` (если удобнее
  таблицей).
- shadcn в `src/components/ui`: `Card`, `Badge` (чипы групп), `Button`, `Field`, `FieldLabel`,
  `FieldError`, `FieldDescription`, `Input`, `Select` (`SelectTrigger`, `SelectValue`,
  `SelectContent`, `SelectItem`).
- Иконки — `lucide-react` (`Plus`, `Pencil`, `Trash2`, `UsersRound` …).

Цвета только токенами (`text-muted-foreground`, `bg-secondary` …), весь текст по-русски.

## Критерии приёмки

- [ ] На `/admin/structure` под блоком «Факультеты» — специальности **по факультетам**: у каждой
      специальности видны код, название и её группы с числом студентов (например, «ИВТ-26-1 · 25»).
- [ ] Факультет без специальностей и специальность без групп показывают понятную пустую надпись,
      а не пустое место.
- [ ] «Добавить специальность» и «Изменить» открывают диалог с полями «Факультет» (выбор из списка),
      «Название», «Код»; при изменении поля заполнены текущими значениями.
- [ ] «Добавить группу» и «Изменить» — диалог с полями «Специальность» (выбор из списка),
      «Название», «Год поступления».
- [ ] Повтор кода специальности или названия группы показывает ошибку **под своим полем**; поле
      помечено `aria-invalid` и связано с текстом ошибки через `aria-describedby`; введённое не пропадает.
- [ ] «Удалить» спрашивает подтверждение. Удаление специальности с группами или группы со студентами
      показывает «Нельзя удалить: есть связанные записи», и ничего со страницы не исчезает.
- [ ] После успешного сохранения или удаления диалог закрывается, появляется тост, а список уже
      обновлён — без перезагрузки страницы.
- [ ] У каждого поля видимая подпись; у кнопок-иконок понятный `aria-label` с названием записи;
      всё проходится клавиатурой (Tab, Enter, Esc, стрелки в списке выбора).
- [ ] Блок аккуратен в светлой и тёмной теме, на широком экране и на ширине 390 px.
- [ ] `e2e/admin-specialties-groups.spec.ts`: создать специальность и группу → увидеть их и тост →
      изменить → удалить; дубль названия группы; удаление демо-специальности с группами.
      Тест убирает за собой всё, что создал.
- [ ] `bun run typecheck`, `bun run lint`, `bun run test`, `bun run e2e` — без ошибок.

## Тема для повторения

- **Dialog + `useActionState`.** Как `FormDialog` связывает форму с серверным действием, откуда
  берутся `state.fieldErrors` и почему диалог после закрытия открывается без старых ошибок.
- **Серверный → клиентский компонент через props.** Страница (серверная) читает БД и передаёт
  дерево вашему блоку. В клиентский компонент можно передать данные (числа, строки, массивы,
  объекты), но не функции и не классы. Подумайте, какие части блока должны быть клиентскими,
  а какие могут остаться серверными.
- **Тост** (`sonner`): кто его показывает и почему вам не нужно вызывать `toast` самим.
- **Когда данные обновляются после Server Action.** `adminAction` вызывает
  `revalidatePath("/admin/structure")`, и новый вид страницы приходит в том же ответе на действие.
  Почему поэтому не нужен ни `router.refresh()`, ни `useState` со списком.

## Подсказки

<details>
<summary>1. Как устроить блок</summary>

`specialties-section.tsx` может остаться серверным компонентом (как `faculties-section.tsx`):
`faculties.map(...)` → карточка факультета с заголовком `h3` и кнопкой «Добавить специальность» →
список специальностей → в каждой ряд чипов групп (`Badge variant="secondary"`) и кнопка «Добавить
группу». Диалоги и кнопки удаления — клиентские компоненты из ваших `*-dialog.tsx`, им передаёте
только данные: `<SpecialtyDialog faculties={options} specialty={s} />`.
</details>

<details>
<summary>2. Откуда взять варианты для списков выбора</summary>

Из того же дерева: факультеты — `faculties.map(({ id, name }) => ({ id, name }))`, специальности —
`faculties.flatMap((f) => f.specialties.map(({ id, name }) => ({ id, name })))`. Посчитайте их один
раз в секции и передайте в диалоги.
</details>

<details>
<summary>3. Как Select попадает в FormData</summary>

`Select` из `src/components/ui/select.tsx` — это Base UI. Дайте корню `name="facultyId"` и
`items={options.map((o) => ({ value: String(o.id), label: o.name }))}`: Base UI создаст скрытый
input, а `SelectValue` покажет название, а не id. Значение по умолчанию при изменении —
`defaultValue={String(specialty.facultyId)}`. Если добавлять специальность прямо из карточки
факультета, этот факультет и стоит выбрать заранее. Подпись: `<FieldLabel htmlFor="specialty-faculty">`
и `id="specialty-faculty"` у `SelectTrigger`, туда же `aria-invalid` и `aria-describedby`.
</details>

<details>
<summary>4. Как отличить «добавить» от «изменить»</summary>

Как в `faculty-dialog.tsx`: проп `specialty?` / `group?`. Есть — заголовок «Изменить …», поля с
`defaultValue`, скрытый `<input type="hidden" name="id" value={…} />`. Нет — пустая форма без `id`.
Имейте в виду, что `FacultyNode` не хранит `facultyId` у специальности и `specialtyId` у группы:
вы знаете их по тому, внутри какого факультета или специальности рисуете кнопку.
</details>

<details>
<summary>5. Почему у группы «0 студентов», а удалить её нельзя</summary>

`studentsCount` не считает архивных студентов, а в базе они по-прежнему числятся в группе, поэтому
внешний ключ не даёт её удалить. Это правильное поведение, сообщение «Нельзя удалить: есть связанные
записи» здесь честное.
</details>

<details>
<summary>6. Как написать e2e, не испортив демо-данные</summary>

Создавайте записи с узнаваемыми именами («E2E Специальность», код `E2E-01`, группа `E2E-26-1`) и
удаляйте их в конце того же теста, сначала группу, потом специальность. Кнопки ищите по ролям:
`page.getByRole("button", { name: "Изменить группу «E2E-26-1»" })`, вариант списка —
`page.getByRole("option", { name: "…" })`. Тост — `page.locator("[data-sonner-toast]")`.
</details>
