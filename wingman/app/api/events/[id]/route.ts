import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api/http";
import { getCurrentUser } from "@/lib/auth/server";
import { isOperator } from "@/lib/auth/permissions";
import { eventShowsBookWithWingman } from "@/lib/marketplace/offers";
import { mapPublicEvent } from "@/lib/marketplace/queries";
import { getCatalogPriceMap } from "@/lib/catalog/service";
import { getPublicEvent, listBookableOffers } from "@/lib/marketplace/service";
import { calendarDate, scheduleFromVisit, visitForCustomer } from "@/lib/events/customer-visit";
import { venueBookingEvent, venueIdFromBooking } from "@/lib/venues/open-booking";

export const runtime = "nodejs";

function coordinate(value: unknown): number | null {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function textOrNull(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const openVenueId = venueIdFromBooking(id);
  if (id.startsWith("venue-")) {
    if (!openVenueId) return jsonError("Event not found.", 404);
    try {
      const event = await venueBookingEvent(openVenueId);
      if (!event) return jsonError("Event not found.", 404);
      const visit = await visitForCustomer({
        venueId: openVenueId,
        category: event.experienceCategory,
        bookingMode: "open",
      });
      return NextResponse.json(
        {
          event: { ...event, visit, schedule: scheduleFromVisit(visit) },
          availableWingmen: [],
          availableWingmanCount: 0,
          offers: [],
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch {
      return jsonError("Event is unavailable right now.", 503);
    }
  }
  let row;
  try {
    row = await getPublicEvent(id);
  } catch {
    return jsonError("Event is unavailable right now.", 503);
  }
  if (!row) return jsonError("Event not found.", 404);
  const viewer = await getCurrentUser();
  const operator = Boolean(viewer && isOperator(viewer));
  const discovery = String(row.discovery_status ?? "");
  const published = discovery === "discovery_ready" || discovery === "bookable";
  const customerVisible =
    published &&
    String(row.import_status ?? "approved") === "approved" &&
    !row.merged_into_id &&
    !row.stale;
  // Drafts stay off Discover. A signed-in admin can open the booking steps to check a saved slot.
  if ((!customerVisible && !operator) || row.merged_into_id || row.stale || discovery === "cancelled" || discovery === "expired") {
    return jsonError("Event not found.", 404);
  }
  const bookable = eventShowsBookWithWingman({
    discoveryStatus: String(row.discovery_status),
    hasBookableOffer: Boolean(row.has_bookable_offer),
    bookingStatus: String(row.booking_status ?? "DISCOVERY_ONLY"),
  });
  let offers;
  let marks: Array<Record<string, unknown>>;
  try {
    offers = bookable ? await listBookableOffers(String(row.id)) : [];
    const { getSql } = await import("@/lib/neon");
    marks = (await getSql()`
      SELECT m.mark_type, w.id AS wingman_id, w.display_name, w.photo_url, w.areas, w.specialties
      FROM wingman_event_marks m
      JOIN wingmen w ON w.id = m.wingman_id
      WHERE m.event_id = ${String(row.id)}
        AND w.verification_status = 'verified'
        AND COALESCE(w.is_test_fixture, false) = false
        AND w.suspended_at IS NULL
    `) as Array<Record<string, unknown>>;
  } catch {
    return jsonError("Event is unavailable right now.", 503);
  }
  const timeText = textOrNull(row.local_time_text);
  const visit = await visitForCustomer({
    venueId: textOrNull(row.venue_id),
    category: textOrNull(row.experience_category) ?? textOrNull(row.category),
    sourceSlug: textOrNull(row.source_slug),
    name: textOrNull(row.name),
    eventId: textOrNull(row.id) ?? "",
    localDate: calendarDate(row.local_date),
    localTimeText: timeText,
    timeTba: row.time_tba === true || row.time_tba === "true" || /tbd|tba|unknown/i.test(timeText ?? ""),
    scheduleStatus: textOrNull(row.schedule_status),
    bookingMode: textOrNull(row.booking_mode),
    availability: row.availability,
    availabilityRules: row.availability_rules,
  });
  return NextResponse.json({
    event: {
      ...mapPublicEvent(row, bookable, await getCatalogPriceMap()),
      maxGuests: row.max_guests == null ? null : Number(row.max_guests),
      latitude: coordinate(row.latitude) ?? coordinate(row.venue_latitude),
      longitude: coordinate(row.longitude) ?? coordinate(row.venue_longitude),
      address: textOrNull(row.address) ?? textOrNull(row.venue_address),
      visit,
      schedule: scheduleFromVisit(visit),
    },
    availableWingmen: marks,
    availableWingmanCount: new Set(marks.map((item) => String(item.wingman_id))).size,
    offers: offers.map((offer) => ({
      id: offer.id,
      serviceType: offer.service_type,
      tablePackageName: offer.table_package_name,
      maxGroupSize: offer.max_group_size,
      minimumSpendCents: offer.minimum_spend_cents,
      serviceFeeCents: offer.service_fee_cents,
      taxesAndFeesCents: offer.taxes_and_fees_cents,
      arrivalWindow: offer.arrival_window,
      dressRequirement: offer.dress_requirement,
      ageRequirement: offer.age_requirement,
      cancellationTerms: offer.cancellation_terms,
      terms: offer.terms,
      expiresAt: offer.expires_at,
      wingman: {
        id: offer.wingman_id,
        displayName: offer.display_name,
        photoUrl: offer.photo_url,
        areas: offer.areas,
        specialties: offer.specialties,
      },
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
