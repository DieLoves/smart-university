import { describe, expect, it } from "vitest";
import { resolveFilterValue } from "@/lib/filter-value";
import { specialtyLabel } from "@/lib/specialty-label";

const options = [{ value: "1" }, { value: "2" }];

describe("FilterBar value", () => {
  it("keeps a URL value that is in options", () => {
    expect(resolveFilterValue("2", options)).toBe("2");
  });
  it("ignores a URL value that is not in options (shows «Все»)", () => {
    expect(resolveFilterValue("999", options)).toBe("");
    expect(resolveFilterValue(null, options)).toBe("");
  });
  it("falls back to the default value when the URL value is unknown", () => {
    expect(resolveFilterValue("999", options, "1")).toBe("1");
  });
});

describe("specialtyLabel", () => {
  it("is «код · название»", () => {
    expect(specialtyLabel({ code: "09.03.01", name: "Информатика" })).toBe("09.03.01 · Информатика");
  });
});
