import { describe, expect, it } from "vitest";
import { toDataUrl, withDataUrlSeq, dataUrlToBytes, dataUrlSeq } from "@/lib/profile/avatar-bytes";
import { profilePhotoVersion, shouldCommitProfilePhoto, staffProfilePhotoUrl } from "@/lib/profile/staff-photo";
import { doorGuestStatus, doorOccupiedSeats, doorRosterSummary, filterDoorRoster } from "@/lib/events/door-roster";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function jpeg(): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[30] = 0xff;
  bytes[31] = 0xd9;
  return bytes;
}

describe("staff profile photos", () => {
  it("keys the photo URL by profile id, not by the shared display name", () => {
    const first = staffProfilePhotoUrl(A, "100");
    const second = staffProfilePhotoUrl(B, "200");
    expect(first).toContain(A);
    expect(second).toContain(B);
    expect(first).not.toBe(second);
    expect(staffProfilePhotoUrl("not-an-id", "1")).toBeNull();
  });

  it("prefers a generation already stored on the photo, then updated_at", () => {
    expect(profilePhotoVersion({ photoUrl: "https://cdn.example/profiles/abc/1730000000000.jpg?v=9" })).toBe("1730000000000");
    expect(profilePhotoVersion({ seq: "1730000000002", updatedAt: "2020-01-01T00:00:00.000Z" })).toBe("1730000000002");
    expect(profilePhotoVersion({ updatedAt: "2020-01-01T00:00:00.000Z" })).toBe(String(Date.parse("2020-01-01T00:00:00.000Z")));
  });

  it("keeps a newer upload when an older one finishes later", () => {
    const stored = withDataUrlSeq(toDataUrl("jpeg", jpeg()), "1730000000002");
    expect(dataUrlSeq(stored)).toBe("1730000000002");
    expect(dataUrlToBytes(stored)?.mime).toBe("image/jpeg");
    expect(shouldCommitProfilePhoto(stored, "1730000000001")).toBe(false);
    expect(shouldCommitProfilePhoto(stored, "1730000000002")).toBe(true);
    expect(shouldCommitProfilePhoto(stored, "1730000000003")).toBe(true);
    expect(shouldCommitProfilePhoto(toDataUrl("jpeg", jpeg()), "1730000000001")).toBe(true);
  });
});

describe("door roster", () => {
  const rows = [
    { guestName: "Maya Brooks", cancelled: false, statusLabel: "Booked", arrivedAt: null, passCode: "WM-1", party: 1 },
    { guestName: "Maya Brooks", cancelled: false, statusLabel: "Booked", arrivedAt: "2026-12-11T04:00:00.000Z", passCode: "WM-2", party: 1 },
    { guestName: "Nina Patel", cancelled: true, statusLabel: "Refunded", arrivedAt: null, passCode: null, party: 1 },
  ];

  it("splits expected, arrived, and cancelled without using the display name as identity", () => {
    expect(filterDoorRoster(rows, "expected", "").map((row) => row.passCode)).toEqual(["WM-1"]);
    expect(filterDoorRoster(rows, "arrived", "").map((row) => row.passCode)).toEqual(["WM-2"]);
    expect(filterDoorRoster(rows, "all", "maya")).toHaveLength(2);
    expect(filterDoorRoster(rows, "all", "wm-2")).toHaveLength(1);
    expect(doorGuestStatus(rows[2]!)).toBe("Refunded");
    expect(doorRosterSummary(6, 2)).toBe("6 guests total · 2 arrived · 4 remaining");
  });

  it("counts nightclub and yacht as one seat and dinner up to two", () => {
    expect(doorOccupiedSeats("nightclub", 4)).toBe(1);
    expect(doorOccupiedSeats("yacht", 2)).toBe(1);
    expect(doorOccupiedSeats("dinner", 1)).toBe(1);
    expect(doorOccupiedSeats("dinner", 2)).toBe(2);
    expect(doorOccupiedSeats("dinner", 5)).toBe(2);
    expect(doorOccupiedSeats("pool_party", 2)).toBe(2);
  });
});
