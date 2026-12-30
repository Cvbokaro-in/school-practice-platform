/*
 * The hanging sign-in lamp's motion: a pendulum on a slightly springy cord, with the pull chain hanging from it.
 * Angles are radians, positive to the right; lengths are the lamp drawing's units.
 */
export type LampState = { a: number; va: number; s: number; vs: number; c: number; vc: number; cs: number; vcs: number };
export type Held = "shade" | "chain" | null;

export const atRest = (): LampState => ({ a: 0, va: 0, s: 0, vs: 0, c: 0, vc: 0, cs: 0, vcs: 0 });

const throwable = (speed: number) => Math.max(-2, Math.min(2, speed));

/**
 * Moves the lamp on by dt seconds. Whatever is held stays where the finger put it; `lastA` is the lamp's angle one
 * frame ago, which gives a held lamp the speed it is thrown with. `sway` is a swing (radians) the lamp never settles
 * below, as in a draught. Returns false once everything is still.
 */
export function stepLamp(l: LampState, dt: number, held: Held, lastA: number, sway = 0): boolean {
  const before = l.va;
  if (held === "shade") {
    l.va = throwable(l.va * 0.7 + ((l.a - lastA) / dt) * 0.3);
  } else {
    l.va = throwable(l.va); // hard flicks and repeated taps must not send it off the screen
    const swing = Math.hypot(l.a, l.va / Math.sqrt(20)); // how wide it is swinging now
    if (swing < sway / 10) l.va = sway * 2; // hanging still: start it off
    l.va += (-20 * Math.sin(l.a) - (swing < sway ? -0.5 : 0.7) * l.va) * dt; // gravity, and air or draught
    l.a += l.va * dt;
    l.vs += (-220 * l.s - 7 * l.vs) * dt;
    l.s += l.vs * dt;
  }
  if (held !== "chain") {
    // the chain hangs by its own weight and is left behind when the lamp speeds up or slows down
    l.vc += (-90 * Math.sin(l.c) - 2.6 * l.vc) * dt - 0.6 * (l.va - before);
    l.c += l.vc * dt;
    l.vcs += (-260 * l.cs - 9 * l.vcs) * dt;
    l.cs += l.vcs * dt;
  }

  const moving =
    sway > 0 || held !== null ||
    Math.abs(l.a) > 0.004 || Math.abs(l.va) > 0.02 || Math.abs(l.s) > 0.2 || Math.abs(l.vs) > 2 ||
    Math.abs(l.c) > 0.01 || Math.abs(l.vc) > 0.05 || Math.abs(l.cs) > 0.2 || Math.abs(l.vcs) > 2;
  if (!moving) Object.assign(l, atRest());
  return moving;
}
