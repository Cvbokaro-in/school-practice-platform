import { test } from "node:test";
import assert from "node:assert/strict";
import { atRest, stepLamp } from "../src/lib/lampPhysics.ts";

const FRAME = 1 / 60;

test("a lamp let go swings through to the other side, then comes to rest", () => {
  const lamp = { ...atRest(), a: 0.4 };
  let farOtherSide = 0;
  let frames = 0;
  while (stepLamp(lamp, FRAME, null, lamp.a)) {
    farOtherSide = Math.min(farOtherSide, lamp.a);
    assert.ok(++frames < 60 * 30, "still moving after 30 seconds");
  }
  assert.ok(farOtherSide < -0.2, "it should swing well past the middle");
  assert.deepEqual(lamp, atRest());
});

test("a held lamp stays under the finger and keeps the speed it was dragged with", () => {
  const lamp = atRest();
  let last = 0;
  for (let i = 1; i <= 10; i++) {
    lamp.a = i * 0.02;
    stepLamp(lamp, FRAME, "shade", last);
    last = lamp.a;
  }
  assert.equal(lamp.a, 0.2);
  assert.ok(lamp.va > 0.8, "thrown to the right");
  assert.ok(lamp.c < 0, "the chain trails behind");
});

test("a hard flick is capped so the lamp stays on the screen", () => {
  const lamp = { ...atRest(), a: 0.35, va: 40 };
  let widest = 0;
  while (stepLamp(lamp, FRAME, null, lamp.a)) widest = Math.max(widest, Math.abs(lamp.a));
  assert.ok(widest < 0.7, `swung ${widest} radians`);
});

test("with a draught the lamp keeps swaying, and stays gentle", () => {
  const lamp = atRest();
  let widest = 0;
  for (let i = 0; i < 60 * 60; i++) {
    assert.ok(stepLamp(lamp, FRAME, null, lamp.a, 0.055));
    if (i > 60 * 50) widest = Math.max(widest, Math.abs(lamp.a));
  }
  assert.ok(widest > 0.04 && widest < 0.07, `swaying ${widest} radians`);
});
