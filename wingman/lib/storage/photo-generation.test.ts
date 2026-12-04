import { describe, expect, it } from "vitest";
import { photoGeneration, shouldCommitPhoto } from "@/lib/storage/photo-generation";

describe("photo generation", () => {
  it("reads the generation from the object name and ignores a cache-bust query", () => {
    expect(photoGeneration("https://cdn.example/venues/abc/1730000000000.jpg?v=9")).toBe(BigInt("1730000000000"));
    expect(photoGeneration("/photos/events/abc.jpg")).toBeNull();
  });

  it("lets a newer upload win and keeps the previous photo when an older one finishes last", () => {
    const current = "https://cdn.example/venues/id/1730000000002.jpg";
    expect(shouldCommitPhoto(current, "1730000000001")).toBe(false);
    expect(shouldCommitPhoto(current, "1730000000002")).toBe(true);
    expect(shouldCommitPhoto(current, "1730000000003")).toBe(true);
    expect(shouldCommitPhoto("/photos/venues/id.jpg", "1730000000001")).toBe(true);
    expect(shouldCommitPhoto(current, null)).toBe(false);
  });
});
