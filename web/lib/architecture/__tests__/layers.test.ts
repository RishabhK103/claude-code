import { describe, it, expect } from "vitest";
import { layerForModule, fallbackDescription } from "@/lib/architecture/layers";

describe("layerForModule", () => {
  it("returns the override for known modules", () => {
    expect(layerForModule("tools")).toBe("tools");
    expect(layerForModule("components")).toBe("ui");
    expect(layerForModule("services")).toBe("services");
    expect(layerForModule("coordinator")).toBe("core");
    expect(layerForModule("entrypoints")).toBe("entry");
    expect(layerForModule("state")).toBe("data");
  });

  it("falls back to infra for unknown modules", () => {
    expect(layerForModule("unknownModule")).toBe("infra");
    expect(layerForModule("")).toBe("infra");
  });
});

describe("fallbackDescription", () => {
  it("returns a curated description when one exists", () => {
    expect(fallbackDescription("tools")).toMatch(/tool/i);
    expect(fallbackDescription("coordinator")).toMatch(/coordin/i);
  });

  it("returns a generic description for unknown modules", () => {
    expect(fallbackDescription("widgets")).toBe("Top-level src/widgets/ module");
  });
});
