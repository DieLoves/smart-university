import { describe, expect, it } from "vitest";
import { assertResettable } from "../../scripts/prisma-reset";

describe("assertResettable", () => {
  it.each([
    ["postgresql://su_owner:pw@127.0.0.1:5433/smartuni", "smartuni"],
    ["postgresql://su_owner:pw@localhost:5433/smartuni_test", "smartuni_test"],
    ["postgresql://su_owner:pw@127.0.0.1:5433/smartuni_test?schema=public", "smartuni_test"],
  ])("allows %s", (url, db) => {
    expect(assertResettable(url, "5433")).toBe(db);
  });

  it.each([
    ["another host", "postgresql://su_owner:pw@10.0.0.5:5433/smartuni"],
    ["another port", "postgresql://su_owner:pw@127.0.0.1:5432/smartuni"],
    ["the default port", "postgresql://su_owner:pw@127.0.0.1/smartuni"],
    ["another database", "postgresql://su_owner:pw@127.0.0.1:5433/postgres"],
    ["a redirecting host parameter", "postgresql://su_owner:pw@127.0.0.1:5433/smartuni?host=/var/run/other"],
    ["a redirecting dbname parameter", "postgresql://su_owner:pw@127.0.0.1:5433/smartuni_test?dbname=prod"],
  ])("refuses %s", (_, url) => {
    expect(() => assertResettable(url, "5433")).toThrow(/refusing to reset/);
  });

  it("allows the configured port of a PostgreSQL installed without Docker", () => {
    expect(assertResettable("postgresql://su_owner:pw@127.0.0.1:5432/smartuni", "5432")).toBe("smartuni");
    expect(() =>
      assertResettable("postgresql://su_owner:pw@127.0.0.1:5433/smartuni", "5432"),
    ).toThrow(/refusing to reset/);
  });

  it("refuses an unparsable URL", () => {
    expect(() => assertResettable("not a url")).toThrow(/cannot be parsed/);
  });
});
