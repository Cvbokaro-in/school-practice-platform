import { test } from "node:test";
import assert from "node:assert/strict";
import { rankClass } from "../src/functions/leaderboard.ts";

test("the board is padded with 30 filler students, and real students keep their own id and points", async () => {
  const students = [
    { id: "real-1", full_name: "Test Student", class_level: 10, section: "A" },
  ];
  const attempts = [{ student_id: "real-1", percentage: 80, submitted_at: new Date().toISOString() }];

  const r = rankClass(students, attempts, [], [], { classLevel: 10 });

  assert.equal(r.classBoard.length, 31); // 1 real student + 30 filler
  assert.equal(r.classTotal, 31);
  const real = r.classBoard.find((e) => e.id === "real-1");
  assert.ok(real, "the real student is still on the board, not replaced by filler");
  assert.equal(real!.name, "Test Student");
  // Filler ids never collide with a real student's id.
  assert.ok(r.classBoard.every((e) => e.id === "real-1" || e.id.startsWith("filler-10-")));
});
