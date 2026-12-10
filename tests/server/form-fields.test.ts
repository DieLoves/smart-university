import { describe, expect, it } from "vitest";
import { INT4_MAX } from "@/lib/ids";
import { blankToUndefined, deleteSchema, optionalId, requiredId, text } from "@/lib/form-fields";
import { clampPage } from "@/lib/search-params";

describe("requiredId", () => {
  const schema = requiredId("Выберите значение");
  it.each([["0"], ["-3"], [String(INT4_MAX + 1)], [""], ["   "], ["abc"], ["1.5"]])("rejects %j", (v) => {
    const r = schema.safeParse(v);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("Выберите значение");
  });
  it("accepts 1 and INT4_MAX", () => {
    expect(schema.parse("1")).toBe(1);
    expect(schema.parse(String(INT4_MAX))).toBe(INT4_MAX);
  });
});

describe("optionalId", () => {
  it("maps blank to undefined", () => {
    expect(optionalId.parse("")).toBeUndefined();
    expect(optionalId.parse("  ")).toBeUndefined();
    expect(optionalId.parse(undefined)).toBeUndefined();
  });
  it("parses a valid id and rejects bad ones", () => {
    expect(optionalId.parse("7")).toBe(7);
    expect(optionalId.safeParse("0").success).toBe(false);
    expect(optionalId.safeParse(String(INT4_MAX + 1)).success).toBe(false);
  });
});

describe("helpers", () => {
  it("blankToUndefined", () => {
    expect(blankToUndefined(" ")).toBeUndefined();
    expect(blankToUndefined("x")).toBe("x");
  });
  it("text trims and limits", () => {
    const t = text(3, "пусто", "длинно");
    expect(t.parse(" ab ")).toBe("ab");
    expect(t.safeParse("  ").success).toBe(false);
    expect(t.safeParse("abcd").success).toBe(false);
  });
  it("deleteSchema takes an id", () => {
    expect(deleteSchema.parse({ id: "5" })).toEqual({ id: 5 });
    expect(deleteSchema.safeParse({ id: "" }).success).toBe(false);
  });
});

describe("clampPage", () => {
  it("page beyond last → last", () => expect(clampPage(9, 30, 25)).toBe(2));
  it("0 → 1", () => expect(clampPage(0, 30, 25)).toBe(1));
  it("total 0 → 1", () => expect(clampPage(3, 0, 25)).toBe(1));
  it("keeps a valid page", () => expect(clampPage(2, 50, 25)).toBe(2));
});
