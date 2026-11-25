import { describe, expect, it } from "vitest";
import { assertDistinctTeacherPasswords, assertOwnerUrl } from "../../scripts/db-admin";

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

describe("assertOwnerUrl", () => {
  it("accepts the owner role su_owner", () => {
    expect(() => assertOwnerUrl("postgresql://su_owner:pw@127.0.0.1:5432/smartuni")).not.toThrow();
  });

  it.each([
    ["the installation superuser", "postgresql://postgres:pw@127.0.0.1:5432/smartuni", "«postgres»"],
    ["the application role", "postgresql://su_app:pw@127.0.0.1:5433/smartuni", "«su_app»"],
    ["no user at all", "postgresql://127.0.0.1:5433/smartuni", "«\\(не указан\\)»"],
  ])("rejects %s with a Russian message", (_, url, shown) => {
    expect(() => assertOwnerUrl(url, "MIGRATE_DATABASE_URL")).toThrow(
      new RegExp(`MIGRATE_DATABASE_URL должен подключаться как su_owner, а не ${shown}`),
    );
  });
});
