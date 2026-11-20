# F01. Регистрация и «забыли пароль»

> Выдано: 2026-11-20 · **Дата страховки: 2026-11-30** · Оценка: 2–3 часа
> Как сдавать и что я проверяю — в [README](README.md).

## Цель

Сделать три страницы входной зоны: регистрацию, запрос сброса пароля и ввод нового пароля.
Серверная часть готова и покрыта тестами, ваша задача — формы. По пути вы вспомните, как форма
работает с Server Action через `useActionState`, как показывать ошибки zod под полями и чем
контролируемое поле отличается от неконтролируемого.

## Маршруты

Сейчас на всех трёх стоит заглушка `<TaskStub id="F01" />`. Замените её своей формой.

| Маршрут | Файл страницы | Что на ней |
|---|---|---|
| `/register` | `src/app/(auth)/register/page.tsx` | заявка на учётную запись студента или преподавателя |
| `/forgot-password` | `src/app/(auth)/forgot-password/page.tsx` | запрос ссылки для сброса пароля |
| `/reset-password/[token]` | `src/app/(auth)/reset-password/[token]/page.tsx` | ввод нового пароля по ссылке |

Сами формы — клиентские компоненты рядом со страницей, по образцу эталона: например,
`register/register-form.tsx`, `forgot-password/forgot-form.tsx`, `reset-password/[token]/reset-form.tsx`.
Страница остаётся серверным компонентом: заголовок + форма. Общий макет (логотип, переключатель
темы, правая панель) уже даёт `src/app/(auth)/layout.tsx`, его не трогаем.

## Что уже готово на сервере

Всё в `src/server/auth/`. Не меняйте эти файлы: если чего-то не хватает, напишите мне.

**Server Actions** (`actions.ts`) — все с сигнатурой для `useActionState`:

```ts
export type FormState = {
  ok?: boolean;                             // true — успех
  message?: string;                         // общее сообщение формы (успех или ошибка)
  fieldErrors?: Record<string, string[]>;   // ошибки zod по именам полей
};

registerAction(prev: FormState, formData: FormData): Promise<FormState>
forgotPasswordAction(prev: FormState, formData: FormData): Promise<FormState>
resetPasswordAction(prev: FormState, formData: FormData): Promise<FormState>
```

| Действие | Ждёт поля (`name` у инпутов) | Возвращает |
|---|---|---|
| `registerAction` | `email`, `password`, `passwordConfirm`, `role` (`student` или `teacher`), `lastName`, `firstName`, `middleName` (необяз.), `cardNo` (обязателен для студента) | `fieldErrors` при ошибках; `fieldErrors.email` = «Этот e-mail уже зарегистрирован»; при успехе `{ ok: true, message }` |
| `forgotPasswordAction` | `email` | всегда `{ ok: true, message }` с одинаковым текстом, есть такой e-mail или нет (ошибка только у пустого/кривого e-mail) |
| `resetPasswordAction` | `token` (скрытое поле), `password`, `passwordConfirm` | `fieldErrors` (в т. ч. «Пароли не совпадают» у `passwordConfirm`); `message` «Ссылка устарела…» / «Ссылка недействительна…»; при успехе `{ ok: true, message }` |

**Схемы zod** (`schemas.ts`): `registerSchema`, `forgotSchema`, `resetSchema`. Тексты ошибок уже
по-русски, на клиенте их не дублируйте: показывайте то, что пришло в `fieldErrors`.

**Почты нет.** После «забыли пароль» ссылка вида `http://localhost:3000/reset-password/<token>`
печатается в консоль сервера строкой `[demo-mail] …`: копируйте её оттуда.

## Эталон

`src/app/(auth)/login/login-form.tsx` — форма входа. Там прокомментировано всё, что нужно:
`useActionState`, общая ошибка в `Alert`, ошибки под полями через `FieldError`,
`aria-invalid` / `aria-describedby`, блокировка кнопки и спиннер, контролируемое поле e-mail.
Страница-обёртка — `src/app/(auth)/login/page.tsx`.

## Компоненты shadcn

Уже установлены в `src/components/ui/`:

- `Field`, `FieldGroup`, `FieldLabel`, `FieldError`, `FieldDescription`, `FieldSet`, `FieldLegend`
  (`field.tsx`). В стиле base-nova это замена старого `Form`: разметка поля, подпись и ошибка
  без react-hook-form, нам он и не нужен.
- `Input`, `Button`, `Alert` / `AlertDescription`, `Spinner`.
- `RadioGroup` / `RadioGroupItem` (`radio-group.tsx`) — выбор роли.
- `Select` (`select.tsx`) — если роль удобнее выбирать списком; одного из двух достаточно.

Цвета только токенами (`text-muted-foreground`, `bg-card` …), без `#hex` и `text-zinc-500`.

## Критерии приёмки

- [ ] `/register`: поля фамилия, имя, отчество (необязательное), e-mail, пароль, повтор пароля, роль.
- [ ] Поле «№ студбилета» видно **только** когда выбрана роль «Студент»; для «Преподавателя» его нет.
- [ ] Ошибки zod показываются **под своими полями** (по `fieldErrors`), поле с ошибкой помечено
      `aria-invalid` и связано с текстом ошибки через `aria-describedby`.
- [ ] После ошибки введённые данные не пропадают (кроме паролей — их можно очищать).
- [ ] После успешной регистрации вместо формы — экран «Заявка отправлена, дождитесь активации»
      со ссылкой «Ко входу».
- [ ] Повторная регистрация того же e-mail показывает «Этот e-mail уже зарегистрирован» под полем e-mail.
- [ ] `/forgot-password`: после отправки — **одно и то же** сообщение и для существующего,
      и для несуществующего e-mail (проверьте оба: `student@smartuni.local` и выдуманный).
- [ ] `/reset-password/[token]`: два поля пароля; несовпадение показывает «Пароли не совпадают»
      под вторым полем; устаревшая или использованная ссылка показывает общее сообщение
      со ссылкой «Запросить сброс заново» (`/forgot-password`).
- [ ] После успешного сброса — сообщение и ссылка «Войти»; со старым паролем войти уже нельзя, с новым — можно.
- [ ] Во время отправки кнопка заблокирована и показывает, что идёт работа.
- [ ] У каждого поля есть видимая подпись; всё проходится клавиатурой (Tab, Enter, стрелки в RadioGroup).
- [ ] Страницы выглядят аккуратно в светлой и тёмной теме и на ширине 390 px.
- [ ] Ссылки: со входа на регистрацию и «Забыли пароль?» (уже есть), с регистрации и сброса — обратно ко входу.
- [ ] `bun run typecheck`, `bun run lint`, `bun run test` — без ошибок.

Проверить регистрацию до конца можно так: зарегистрируйтесь, затем попробуйте войти —
увидите «Учётная запись ожидает активации администратором». Активацию сделаем в волне 4.

## Тема для повторения

- **`useActionState`** — состояние формы, которое возвращает Server Action; третий элемент — `pending`.
- **`useFormStatus`** (из `react-dom`) — тот же `pending`, но для компонента *внутри* формы:
  например, отдельная `SubmitButton`. Попробуйте вынести кнопку в такой компонент хотя бы в одной форме.
- **Контролируемые и неконтролируемые поля.** Неконтролируемое: значение живёт в DOM, читается из
  `FormData` при отправке (`name` + `defaultValue`). Контролируемое: значение в `useState`
  (`value` + `onChange`). React 19 сбрасывает неконтролируемые поля после отправки формы через
  `action` — подумайте, какие поля регистрации должны пережить ошибку и как это сделать.
- Почему валидация только на сервере и где здесь граница между Server и Client Components.

## Подсказки

<details>
<summary>1. Как показать поле «№ студбилета» только для студента</summary>

Роль — контролируемое состояние: `const [role, setRole] = useState("student")`, а `RadioGroup`
получает `value={role}` и `onValueChange={(value) => setRole(value as "student" | "teacher")}`. Дальше обычный условный рендер:
`{role === "student" ? <Field>…cardNo…</Field> : null}`. Чтобы `role` попала в `FormData`,
у `RadioGroup` должен быть `name="role"` (Base UI сам создаст скрытый input).
</details>

<details>
<summary>2. Как сохранить введённое после ошибки</summary>

Самый прямой путь — сделать нужные поля контролируемыми, как e-mail в эталоне. Для формы
с семью полями удобнее один объект: `const [values, setValues] = useState({ lastName: "", … })` и
общий обработчик `onChange={(e) => setValues((v) => ({ ...v, [e.target.name]: e.target.value }))}`.
</details>

<details>
<summary>3. Как показать экран «Заявка отправлена» вместо формы</summary>

`registerAction` при успехе возвращает `{ ok: true, message }`. В компоненте формы:
`if (state.ok) return <…экран успеха…/>` до основного `return` с формой.
</details>

<details>
<summary>4. Как передать токен из адреса в форму сброса</summary>

В Next.js 16 `params` у страницы — это Promise: `const { token } = await params`. С включёнными
Cache Components чтение `params` динамического маршрута должно быть внутри `<Suspense>`: страница
рендерит `<Suspense><ResetSection params={params} /></Suspense>`, а асинхронный `ResetSection` уже
делает `await params` и отдаёт `token` в клиентскую форму. В форме токен уходит скрытым полем:
`<input type="hidden" name="token" value={token} />`. Тип пропсов — `PageProps<"/reset-password/[token]">`.
</details>

<details>
<summary>5. Где взять ошибку поля</summary>

`state.fieldErrors?.passwordConfirm?.[0]` — первая ошибка поля `passwordConfirm`. Ключи совпадают
с атрибутами `name` инпутов. Готовый образец — `errors.email?.[0]` в эталоне.
</details>
