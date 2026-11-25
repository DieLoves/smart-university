import { describe, expect, it } from "vitest";
import { assertDistinctTeacherPasswords } from "../../scripts/db-admin";

describe("assertDistinctTeacherPasswords", () => {
  it("accepts different teacher passwords", () => {
    expect(() =>
      assertDistinctTeacherPasswords({ SU_T_DEMO1_PASSWORD: "one-1", SU_T_DEMO2_PASSWORD: "two-2" }),
    ).not.toThrow();
  });

  it("rejects equal teacher passwords with a Russian message naming the variables", () => {
    expect(() =>
      assertDistinctTeacherPasswords({
        SU_T_DEMO1_PASSWORD: "same",
        SU_T_DEMO2_PASSWORD: "same",
        SU_APP_PASSWORD: "same",
      }),
    ).toThrow(/пароли логинов преподавателей должны различаться: SU_T_DEMO1_PASSWORD, SU_T_DEMO2_PASSWORD/);
  });

  it("ignores other variables and unset passwords", () => {
    expect(() => assertDistinctTeacherPasswords({ SU_APP_PASSWORD: "x", SU_ADMIN_PASSWORD: "x" })).not.toThrow();
  });
});
