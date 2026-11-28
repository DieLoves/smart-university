"use client";

/*
 * ЭТАЛОН диалогов админки (задание F04 и все следующие CRUD-страницы смотрят сюда).
 *
 * Один компонент и для «Добавить», и для «Изменить»: есть faculty — поля заполнены его данными и
 * в форме лежит скрытый id, нет — форма пустая, и saveFacultyAction создаёт новую запись.
 * Отправку, ошибки, тост и закрытие делает общий FormDialog (src/components/common/form-dialog.tsx);
 * здесь — только поля. Компонент клиентский: FormDialog получает поля функцией (state) => …,
 * а функцию нельзя передать из серверного компонента в клиентский.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteFacultyAction, saveFacultyAction } from "@/server/structure/actions";
import type { FormState } from "@/server/forms";
import { ConfirmAction } from "@/components/common/confirm-action";
import { FormDialog } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type Faculty = { id: number; name: string; code: string };

export function FacultyDialog({ faculty }: { faculty?: Faculty }) {
  const editing = faculty !== undefined;

  return (
    <FormDialog
      // Кнопка-иконка без текста: подпись для диктора — в aria-label, и в ней есть название
      // факультета, иначе в таблице десяток одинаковых кнопок «Изменить».
      trigger={
        editing ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Изменить факультет «${faculty.name}»`}>
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden data-icon="inline-start" />
            Добавить факультет
          </Button>
        )
      }
      title={editing ? "Изменить факультет" : "Новый факультет"}
      description={editing ? undefined : "Специальности и группы добавляются в него после создания."}
      action={saveFacultyAction}
      submitLabel={editing ? "Сохранить" : "Добавить"}
    >
      {(state) => <FacultyFields faculty={faculty} state={state} />}
    </FormDialog>
  );
}

function FacultyFields({ faculty, state }: { faculty?: Faculty; state: FormState }) {
  const errors = state.fieldErrors ?? {};

  return (
    <>
      {/* id едет на сервер вместе с полями: по нему действие понимает, что это изменение. */}
      {faculty ? <input type="hidden" name="id" value={faculty.id} /> : null}

      {/* Поля НЕКОНТРОЛИРУЕМЫЕ (defaultValue): FormDialog отправляет форму через onSubmit, и
          React их не сбрасывает, поэтому после ошибки введённое остаётся на месте. */}
      <Field data-invalid={errors.name ? true : undefined}>
        <FieldLabel htmlFor="faculty-name">Название</FieldLabel>
        <Input
          id="faculty-name"
          name="name"
          defaultValue={faculty?.name}
          autoComplete="off"
          placeholder="Факультет информационных технологий"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "faculty-name-error" : undefined}
        />
        <FieldError id="faculty-name-error">{errors.name?.[0]}</FieldError>
      </Field>

      <Field data-invalid={errors.code ? true : undefined}>
        <FieldLabel htmlFor="faculty-code">Код</FieldLabel>
        <Input
          id="faculty-code"
          name="code"
          defaultValue={faculty?.code}
          autoComplete="off"
          spellCheck={false}
          placeholder="FIT"
          className="uppercase placeholder:normal-case"
          // Подсказка связана с полем всегда, ошибка — только когда она есть.
          aria-invalid={errors.code ? true : undefined}
          aria-describedby={errors.code ? "faculty-code-hint faculty-code-error" : "faculty-code-hint"}
        />
        <FieldDescription id="faculty-code-hint">
          Короткое обозначение, сохраняется заглавными буквами.
        </FieldDescription>
        <FieldError id="faculty-code-error">{errors.code?.[0]}</FieldError>
      </Field>
    </>
  );
}

export function DeleteFacultyButton({ faculty }: { faculty: Faculty }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Удалить факультет «${faculty.name}»`}>
          <Trash2 aria-hidden />
        </Button>
      }
      title="Удалить факультет?"
      // Удалить можно только пустой факультет: если в нём есть специальности, база откажет (FK),
      // и ConfirmAction покажет «Нельзя удалить: есть связанные записи» прямо в окне.
      description={
        `Факультет «${faculty.name}» будет удалён без возможности восстановления. ` +
        "Факультет со специальностями удалить нельзя."
      }
      confirmLabel="Удалить"
      action={deleteFacultyAction}
      hidden={{ id: String(faculty.id) }}
      destructive
    />
  );
}
