import { describe, expect, it } from "vitest";
import { formErrorText } from "@/lib/form-errors";

describe("formErrorText (ConfirmAction)", () => {
  it("prefers the general message", () => {
    expect(formErrorText({ ok: false, message: "Нельзя удалить", fieldErrors: { id: ["Не выбрана запись"] } })).toBe(
      "Нельзя удалить",
    );
  });
  it("falls back to the first field error", () => {
    expect(formErrorText({ ok: false, fieldErrors: { id: ["Не выбран студент"] } })).toBe("Не выбран студент");
    expect(formErrorText({ ok: false, message: "", fieldErrors: { a: [], b: ["Вторая"] } })).toBe("Вторая");
  });
  it("is undefined for success and for an empty state", () => {
    expect(formErrorText({ ok: true, message: "Готово" })).toBeUndefined();
    expect(formErrorText({})).toBeUndefined();
    expect(formErrorText({ ok: false, fieldErrors: {} })).toBeUndefined();
  });
});
