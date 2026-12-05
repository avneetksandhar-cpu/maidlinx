import { describe, expect, it } from "vitest";
import {
  AVATAR_MAX_BYTES,
  assessAvatarBytes,
  assessProfileWrite,
  dataUrlToBytes,
  toDataUrl,
} from "@/lib/profile/avatar-bytes";

function jpeg(size = 32): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[size - 2] = 0xff;
  bytes[size - 1] = 0xd9;
  return bytes;
}

describe("avatar upload validation", () => {
  it("accepts jpeg, png, and webp bytes", () => {
    expect(assessAvatarBytes(jpeg()).ok).toBe(true);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect(assessAvatarBytes(png)).toMatchObject({ ok: true, kind: "png" });
    const webp = new Uint8Array(12);
    webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(assessAvatarBytes(webp)).toMatchObject({ ok: true, kind: "webp" });
  });

  it("rejects a non-image and an oversized file", () => {
    expect(assessAvatarBytes(new TextEncoder().encode("not a photo"))).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(assessAvatarBytes(new Uint8Array(AVATAR_MAX_BYTES + 1))).toMatchObject({
      ok: false,
      status: 413,
    });
  });

  it("does not store raw HEIC when the server cannot decode it", () => {
    const heic = new Uint8Array(12);
    heic.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
    const result = assessAvatarBytes(heic);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/HEIC/i);
  });

  it("requires the signed-in user and rejects another user's id", () => {
    expect(assessProfileWrite({ userId: null })).toMatchObject({ ok: false, status: 401 });
    expect(assessProfileWrite({ userId: "user-a", requestedUserId: "user-b" })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(assessProfileWrite({ userId: "user-a", requestedUserId: "user-a" })).toEqual({
      ok: true,
      userId: "user-a",
    });
  });

  it("round-trips a cropped jpeg and refuses a text data url", () => {
    const stored = toDataUrl("jpeg", jpeg());
    expect(dataUrlToBytes(stored)?.mime).toBe("image/jpeg");
    expect(dataUrlToBytes("data:text/plain;base64,aGVsbG8=")).toBeNull();
  });
});
