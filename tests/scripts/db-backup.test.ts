import { describe, expect, it } from "vitest";
import {
  backupFileName, buildCommand, compareFingerprints, maskSecrets, parseFingerprint, parseTarget,
} from "../../scripts/lib/pg-tools";

const target = parseTarget("postgresql://su_owner:p%40ss-word@127.0.0.1:5433/smartuni");

describe("parseTarget", () => {
  it("decodes user, password, port and database", () => {
    expect(target).toEqual({
      host: "127.0.0.1", port: "5433", user: "su_owner", password: "p@ss-word", database: "smartuni",
    });
  });
});

describe("backupFileName", () => {
  it("uses the local date as YYYYMMDD", () => {
    expect(backupFileName("smartuni", new Date(2026, 11, 9))).toBe("smartuni-20261209.dump");
  });
});

describe("buildCommand", () => {
  it("runs the host tool against the URL's host and port", () => {
    const { cmd } = buildCommand("local", "pg_dump", ["-Fc"], target);
    expect(cmd).toEqual(["pg_dump", "-h", "127.0.0.1", "-p", "5433", "-U", "su_owner", "-Fc"]);
  });

  it("runs inside the db container on port 5432", () => {
    const { cmd } = buildCommand("docker", "psql", ["-c", "select 1"], target);
    expect(cmd.slice(0, 7)).toEqual(["docker", "compose", "exec", "-T", "-e", "PGPASSWORD", "db"]);
    expect(cmd).toContain("5432");
  });

  it("keeps the password out of the command line and in PGPASSWORD", () => {
    for (const mode of ["local", "docker"] as const) {
      const { cmd, env } = buildCommand(mode, "pg_restore", ["-d", "x"], target);
      expect(cmd.join(" ")).not.toContain("p@ss-word");
      expect(env.PGPASSWORD).toBe("p@ss-word");
    }
  });
});

describe("maskSecrets", () => {
  it("replaces every occurrence and ignores empty secrets", () => {
    expect(maskSecrets("a secret-1 b secret-1", ["secret-1", undefined, ""])).toBe("a *** b ***");
  });
});

describe("fingerprints", () => {
  const a = parseFingerprint("table students|5060\n# triggers|52\n");

  it("parses name|count lines", () => {
    expect(a.get("table students")).toBe(5060);
    expect(a.get("# triggers")).toBe(52);
  });

  it("reports no differences for equal copies", () => {
    expect(compareFingerprints(a, parseFingerprint("table students|5060\n# triggers|52\n"))).toEqual([]);
  });

  it("reports a changed count and a missing table", () => {
    const diffs = compareFingerprints(a, parseFingerprint("table students|5059\n"));
    expect(diffs).toEqual([
      "table students: исходная 5060, восстановленная 5059",
      "# triggers: исходная 52, восстановленная нет",
    ]);
  });
});
