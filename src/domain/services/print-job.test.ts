import assert from "node:assert/strict";
import test from "node:test";

import {
  canTransition,
  clampCopies,
  genTrackCode,
  isPrintTerminal,
  nextPrintStatuses,
} from "./print-job";

test("print job state machine allows only forward transitions or cancel", () => {
  assert.equal(canTransition("received", "printing"), true);
  assert.equal(canTransition("received", "cancelled"), true);
  assert.equal(canTransition("received", "ready"), false);
  assert.equal(canTransition("printing", "ready"), true);
  assert.equal(canTransition("ready", "completed"), true);
  assert.equal(canTransition("completed", "received"), false);
  assert.equal(canTransition("cancelled", "printing"), false);
  assert.deepEqual(nextPrintStatuses("printing"), ["ready", "cancelled"]);
  assert.equal(isPrintTerminal("completed"), true);
  assert.equal(isPrintTerminal("cancelled"), true);
  assert.equal(isPrintTerminal("received"), false);
});

test("clampCopies and tracking codes", () => {
  assert.equal(clampCopies(0), 1);
  assert.equal(clampCopies(-5), 1);
  assert.equal(clampCopies(12.9), 12);
  assert.equal(clampCopies(5000), 999);
  assert.equal(clampCopies(Number.NaN), 1);
  const code = genTrackCode();
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
});
