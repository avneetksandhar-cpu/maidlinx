import { NextResponse } from "next/server";
import { mapTilesStatus } from "@/lib/map/provider";
import { listPublicMapPins } from "@/lib/map/query";

export const runtime = "nodejs";

export async function GET() {
  const tiles = mapTilesStatus();
  try {
    const { pins } = await listPublicMapPins();
    return NextResponse.json(
      { pins, tiles, empty: pins.length === 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { pins: [], tiles, empty: true, error: "The map could not be loaded." },
      { status: 503 },
    );
  }
}
