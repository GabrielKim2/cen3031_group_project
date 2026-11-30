import { describe, expect, it } from "vitest";
import { isObjectId } from "../src/utils/objectId.js";

const id = "65f0c0ffee65f0c0ffee65f0";

describe("isObjectId", () => {
  it("accepts 24 hex characters in either case", () => {
    expect(isObjectId(id)).toBe(true);
    expect(isObjectId(id.toUpperCase())).toBe(true);
  });

  it.each([
    ["too short", id.slice(1)],
    ["too long", `${id}0`],
    ["not hex", `${id.slice(1)}z`],
    ["an array holding one id", [id]],
    ["an object", { $ne: null }],
    ["undefined", undefined],
  ])("rejects %s", (_label, value) => {
    expect(isObjectId(value)).toBe(false);
  });
});
