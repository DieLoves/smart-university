"use client";

/*
 * Диалоги «Добавить занятие» и «Изменить занятие» (перенос: дата, пара, аудитория, тема; курс не
 * меняется). Пересечения (преподаватель, аудитория, группа заняты) проверяет база: её текст
 * показывается над полями, введённое остаётся в форме.
 */

import { Pencil, Plus } from "lucide-react";
import { createLessonAction, updateLessonAction } from "@/server/schedule/actions";
import type { FormState } from "@/server/forms";
import { PAIRS } from "@/lib/pairs";
import { FormDialog } from "@/components/common/form-dialog";
import { SelectField, type Option } from "@/components/common/select-field";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const PAIR_OPTIONS: Option[] = PAIRS.map(([from, to], i) => ({ value: String(i), label: `${i + 1} пара · ${from}–${to}` }));

/** Занятие, которое переносят: только то, что нужно форме и подписям. */
export type EditableLesson = {
  id: number;
  subject: string;
  groupName: string;
  /** YYYY-MM-DD */
  day: string;
  pair: number | null;
  classroomId: number;
  topic: string | null;
};

/** Аудитория, дата, пара, тема — общие поля обоих диалогов. */
function SlotFields({
  prefix,
  state,
  rooms,
  defaults,
}: {
  prefix: string;
  state: FormState;
  rooms: Option[];
  defaults: { classroomId?: number; date?: string; pair?: number | null; topic?: string | null };
}) {
  const error = (name: string) => state.fieldErrors?.[name]?.[0];
  return (
    <>
      <SelectField
        id={`${prefix}-classroomId`}
        name="classroomId"
        label="Аудитория"
        placeholder="Выберите аудиторию"
        options={rooms}
        error={error("classroomId")}
        defaultValue={defaults.classroomId ? String(defaults.classroomId) : undefined}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={error("date") ? true : undefined}>
          <FieldLabel htmlFor={`${prefix}-date`}>Дата</FieldLabel>
          <Input
            id={`${prefix}-date`}
            name="date"
            type="date"
            defaultValue={defaults.date}
            aria-invalid={error("date") ? true : undefined}
            aria-describedby={error("date") ? `${prefix}-date-error` : undefined}
          />
          <FieldError id={`${prefix}-date-error`}>{error("date")}</FieldError>
        </Field>
        <SelectField
          id={`${prefix}-pair`}
          name="pair"
          label="Пара"
          placeholder="Выберите пару"
          options={PAIR_OPTIONS}
          error={error("pair")}
          defaultValue={defaults.pair !== null && defaults.pair !== undefined ? String(defaults.pair) : undefined}
        />
      </div>
      <Field data-invalid={error("topic") ? true : undefined}>
        <FieldLabel htmlFor={`${prefix}-topic`}>Тема</FieldLabel>
        <Input
          id={`${prefix}-topic`}
          name="topic"
          autoComplete="off"
          placeholder="Необязательно"
          defaultValue={defaults.topic ?? undefined}
          aria-invalid={error("topic") ? true : undefined}
          aria-describedby={error("topic") ? `${prefix}-topic-error` : undefined}
        />
        <FieldError id={`${prefix}-topic-error`}>{error("topic")}</FieldError>
      </Field>
    </>
  );
}

export function AddLessonDialog({
  courses,
  periodLabel,
  rooms,
  defaultDate,
}: {
  courses: Option[];
  periodLabel: string | null;
  rooms: Option[];
  /** Дата по умолчанию: сегодня, если показана текущая неделя, иначе её понедельник. */
  defaultDate: string;
}) {
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus aria-hidden data-icon="inline-start" />
          Добавить занятие
        </Button>
      }
      title="Новое занятие"
      description={
        periodLabel
          ? `Курсы семестра «${periodLabel}». Если преподаватель, аудитория или группа в это время заняты, база не пропустит занятие.`
          : undefined
      }
      action={createLessonAction}
      submitLabel="Добавить"
    >
      {(state) => (
        <>
          <SelectField
            id="lesson-new-courseId"
            name="courseId"
            label="Курс"
            placeholder="Дисциплина · группа · преподаватель"
            options={courses}
            error={state.fieldErrors?.courseId?.[0]}
          />
          <SlotFields prefix="lesson-new" state={state} rooms={rooms} defaults={{ date: defaultDate }} />
        </>
      )}
    </FormDialog>
  );
}

export function EditLessonDialog({ lesson, rooms }: { lesson: EditableLesson; rooms: Option[] }) {
  return (
    <FormDialog
      trigger={
        <Button variant="ghost" size="icon-xs" aria-label={`Изменить занятие «${lesson.subject}», ${lesson.groupName}`}>
          <Pencil aria-hidden />
        </Button>
      }
      title="Изменить занятие"
      description={`«${lesson.subject}», группа ${lesson.groupName}. Можно перенести на другую дату, пару или в другую аудиторию.`}
      action={updateLessonAction}
    >
      {(state) => (
        <>
          <input type="hidden" name="lessonId" value={lesson.id} />
          <SlotFields
            prefix={`lesson-${lesson.id}`}
            state={state}
            rooms={rooms}
            defaults={{ classroomId: lesson.classroomId, date: lesson.day, pair: lesson.pair, topic: lesson.topic }}
          />
        </>
      )}
    </FormDialog>
  );
}
