"use client";

import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type Option = { value: string; label: string };

/*
 * Единый список выбора для форм. Base UI создаёт скрытый input с именем name, поэтому значение попадает
 * в FormData; items нужен, чтобы в поле показывалось название, а не id. Ошибка связана с полем через
 * aria-describedby, подпись — через htmlFor/id.
 *
 * key по defaultValue: у неуправляемого Select Base UI ругается в консоли («changing the default value
 * state of an uncontrolled Select»), если defaultValue меняется после монтирования (например, диалог
 * остаётся в дереве, а выбранный в фильтре семестр или группа сменились). С key список просто
 * пересоздаётся с новым значением по умолчанию.
 */
export function SelectField({
  id,
  name,
  label,
  options,
  defaultValue,
  error,
  placeholder = "Выберите значение",
  disabled,
}: {
  id: string;
  name: string;
  label: string;
  options: Option[];
  defaultValue?: string;
  error?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <Field data-invalid={error ? true : undefined} data-disabled={disabled ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select key={defaultValue ?? ""} name={name} items={options} defaultValue={defaultValue ?? null} disabled={disabled}>
        <SelectTrigger
          id={id}
          className="w-full"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </Field>
  );
}
