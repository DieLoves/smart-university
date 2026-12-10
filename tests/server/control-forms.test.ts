import { describe, expect, it } from "vitest";
import { ownerPool } from "../db/client";
import { CONTROL_FORMS } from "@/server/catalog/constants";

describe("CONTROL_FORMS", () => {
  it("equals the values of CHECK curriculum_subjects_control_form_check", async () => {
    const { rows } = await ownerPool.query(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'curriculum_subjects_control_form_check'`,
    );
    expect(rows).toHaveLength(1);
    const values = [...(rows[0].def as string).matchAll(/'([^']+)'::/g)].map((m) => m[1]);
    expect([...CONTROL_FORMS].sort()).toEqual([...new Set(values)].sort());
  });
});
