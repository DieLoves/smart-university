import { describe, expect, it } from "vitest";
import { parseDbError } from "@/server/db-errors";

describe("parseDbError", () => {
  it("parses SU code from prisma error", () => {
    const e = new Error(
      "Invalid `prisma.$queryRaw()` invocation:\n\nraw query failed. Code: `P0001`. Message: `ERROR: SU_FORBIDDEN: недостаточно прав\nCONTEXT: PL/pgSQL function x`",
    );
    expect(parseDbError(e)).toEqual({ code: "SU_FORBIDDEN", message: "недостаточно прав" });
  });

  it("parses SU code from a pg error with cause chain", () => {
    const inner = Object.assign(new Error("SU_EXAM_CLOSED: экзамен закрыт"), { code: "P0001" });
    const outer = new Error("query failed", { cause: inner });
    expect(parseDbError(outer)).toEqual({ code: "SU_EXAM_CLOSED", message: "экзамен закрыт" });
  });

  it("returns null for other errors", () => {
    expect(parseDbError(new Error("connection refused"))).toBeNull();
    expect(parseDbError(new Error("SU_UNKNOWN_CODE: что-то"))).toBeNull();
    expect(parseDbError("SU_FORBIDDEN: строка")).toBeNull();
    expect(parseDbError(null)).toBeNull();
  });
});
