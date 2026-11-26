import { describe, expect, it } from "vite-plus/test";
import { Experience } from "./experience";

describe("independent reading and fire interactions", () => {
  it("ignores log interactions while reading", () => {
    const state = new Experience();
    expect(state.pickUp(0)).toBe(false);
    expect(state.heldLog).toBeNull();
    expect(state.mode).toBe("reading");
  });

  it("preserves the exact reading offset across multiple log interactions", () => {
    const state = new Experience();
    state.enterLandscape(347.5);
    state.pickUp(1);
    expect(state.release()).toBe(1);
    state.pickUp(2);
    state.release();
    expect(state.returnToReading()).toBe(347.5);
    expect(state.mode).toBe("reading");
  });

  it("cannot carry a second log while one is held", () => {
    const state = new Experience();
    state.enterLandscape(80);
    expect(state.pickUp(0)).toBe(true);
    expect(state.pickUp(1)).toBe(false);
    expect(state.release()).toBe(0);
  });

  it("clears carried state on return and remembers the next reading position", () => {
    const state = new Experience();
    state.enterLandscape(120);
    state.pickUp(3);
    state.returnToReading();
    expect(state.heldLog).toBeNull();
    state.enterLandscape(32);
    expect(state.returnToReading()).toBe(32);
    expect(state.release()).toBeNull();
  });
});
