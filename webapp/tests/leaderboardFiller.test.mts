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

test("load-test bots in section DEMO never appear on the board", async () => {
  const students = [
    { id: "real-1", full_name: "Test Student", class_level: 10, section: "A" },
    { id: "bot-1", full_name: "Load Bot", class_level: 10, section: "DEMO" },
  ];
  const at = new Date().toISOString();
  const attempts = ["real-1", "bot-1"].map((student_id) => ({ student_id, percentage: 80, submitted_at: at }));
  const r = rankClass(students, attempts, [], [], { classLevel: 10 });
  assert.ok(!r.classBoard.some((e) => e.id === "bot-1"));
  assert.ok(r.classBoard.some((e) => e.id === "real-1"));
});
