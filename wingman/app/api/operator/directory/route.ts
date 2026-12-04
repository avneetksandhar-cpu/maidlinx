import { after } from "next/server";
import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { scheduleVenueSaved } from "@/lib/places/schedule-pipeline";
import { nextGallerySlot, normalizeGallery } from "@/lib/admin/venue-categories";
import {
  archiveDirectoryVenue,
  clearVenuePhoto,
  commitVenuePhoto,
  getDirectoryVenue,
  listDirectoryVenues,
  putVenueGalleryItem,
  removeVenueGalleryItem,
  restoreDirectoryVenue,
  saveDirectoryVenue,
  setDirectoryVenueActive,
  setVenueGallery,
  setVenueLogo,
} from "@/lib/events/directory";
import { pinSavedVenue } from "@/lib/map/geocode";
import { isUploadSeq, nextUploadSeq, photoGeneration } from "@/lib/storage/photo-generation";
import {
  deleteVenuePhotoObject,
  normalizeGalleryIndex,
  storeVenueAsset,
  storeVersionedPhoto,
  supabaseStorageConfigured,
  type VenueAssetKind,
} from "@/lib/storage/venue-photo";
import { databaseAssetsAvailable } from "@/lib/storage/venue-asset-db";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const UUID = /^[0-9a-f-]{36}$/i;

function validAssetUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) || url.startsWith("/photos/");
}

export async function GET(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const includeArchived = new URL(request.url).searchParams.get("archived") === "1";
  const venues = await listDirectoryVenues({ includeArchived });
  return NextResponse.json({
    venues,
    storageConfigured: supabaseStorageConfigured() || databaseAssetsAvailable(),
    storageHint: null,
  });
}

export async function POST(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("multipart/form-data")) {
      const form = await request.formData();
      const id = String(form.get("id") ?? "");
      const file = form.get("photo");
      const kindRaw = String(form.get("kind") ?? "hero");
      if (kindRaw !== "hero" && kindRaw !== "logo" && kindRaw !== "gallery") {
        return jsonError("Photo kind must be hero, logo, or gallery.", 400);
      }
      const kind: VenueAssetKind = kindRaw;
      if (!UUID.test(id) || !(file instanceof File)) {
        return jsonError("Choose a venue and a photo.", 400);
      }
      const venue = await getDirectoryVenue(id);
      if (!venue) return jsonError("Venue not found.", 404);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request.signal.aborted) return jsonError("Upload interrupted. The previous photo is unchanged.", 400);

      let galleryIndex: number | undefined;
      if (kind === "gallery") {
        const rawIndex = form.get("galleryIndex");
        if (rawIndex !== null && String(rawIndex).trim() !== "") {
          galleryIndex = normalizeGalleryIndex(rawIndex);
        } else {
          const slot = nextGallerySlot(normalizeGallery(venue.gallery));
          if (slot < 0) return jsonError("Gallery is full. Remove a photo first.", 400);
          galleryIndex = slot;
        }
      }

      const uploadSeq = String(form.get("uploadSeq") ?? "");
      const seq = isUploadSeq(uploadSeq) ? uploadSeq : nextUploadSeq();
      const stored =
        kind === "hero"
          ? await storeVersionedPhoto({ kind: "venues", id, seq, bytes })
          : await storeVenueAsset({ venueId: id, kind, bytes, galleryIndex });
      if (!stored.ok) return jsonError(stored.error, 400);
      if (request.signal.aborted) {
        await deleteVenuePhotoObject({ photoUrl: stored.photoUrl });
        return jsonError("Upload interrupted. The previous photo is unchanged.", 400);
      }

      let gallery: string[] | undefined;
      if (kind === "hero") {
        const applied = await commitVenuePhoto(id, stored.photoUrl, seq);
        if (!applied) {
          await deleteVenuePhotoObject({ photoUrl: stored.photoUrl });
          const current = await getDirectoryVenue(id);
          return NextResponse.json({
            ok: true,
            superseded: true,
            kind,
            photoUrl: current?.hero_photo_url ? String(current.hero_photo_url) : null,
            backend: stored.backend,
          });
        }
      }
      else if (kind === "logo") await setVenueLogo(id, stored.photoUrl);
      else gallery = await putVenueGalleryItem(id, stored.photoUrl, galleryIndex);

      return NextResponse.json({
        ok: true,
        kind,
        photoUrl: stored.photoUrl,
        gallery,
        backend: stored.backend,
        storageConfigured: stored.backend === "supabase",
      });
    }

    const body = (await request.json()) as {
      id?: string;
      name?: string;
      neighborhood?: string;
      city?: string;
      priority?: boolean;
      active?: boolean;
      officialUrl?: string;
      address?: string;
      instagram?: string;
      description?: string;
      contactName?: string;
      phone?: string;
      businessEmail?: string;
      hoursText?: string;
      music?: string;
      placeCategories?: string[];
      operatingHours?: Record<string, unknown>;
      logoUrl?: string | null;
      gallery?: string[];
      action?: string;
      photoUrl?: string | null;
      galleryUrl?: string | null;
      galleryIndex?: number;
    };

    const needsVenue = [
      "clear_photo",
      "set_photo_url",
      "archive",
      "restore",
      "set_active",
      "clear_logo",
      "set_logo_url",
      "clear_gallery_item",
      "set_gallery_url",
    ];
    if (body.action && needsVenue.includes(body.action) && (!body.id || !UUID.test(body.id))) {
      return jsonError("Choose a venue.", 400);
    }

    if (body.action === "archive") {
      // Soft delete: archived_at + directory_active=false. Bookings/payments are untouched.
      await archiveDirectoryVenue(body.id!);
      return NextResponse.json({ ok: true, archived: true });
    }

    if (body.action === "restore") {
      await restoreDirectoryVenue(body.id!);
      return NextResponse.json({ ok: true, archived: false, active: false });
    }

    if (body.action === "set_active") {
      if (typeof body.active !== "boolean") return jsonError("Send active true or false.", 400);
      await setDirectoryVenueActive(body.id!, body.active);
      return NextResponse.json({ ok: true, active: body.active });
    }

    if (body.action === "clear_photo") {
      const venue = await getDirectoryVenue(body.id!);
      const existing = venue?.hero_photo_url ? String(venue.hero_photo_url) : null;
      if (existing) await deleteVenuePhotoObject({ photoUrl: existing });
      await clearVenuePhoto(body.id!);
      return NextResponse.json({ ok: true, photoUrl: null });
    }

    if (body.action === "set_photo_url") {
      const url = String(body.photoUrl ?? "").trim();
      if (!url) return jsonError("Paste a photo URL or upload a file.", 400);
      if (!validAssetUrl(url)) return jsonError("Photo URL must be http(s) or a /photos/ path.", 400);
      const applied = await commitVenuePhoto(body.id!, url, photoGeneration(url)?.toString() ?? null);
      if (!applied) {
        const current = await getDirectoryVenue(body.id!);
        return NextResponse.json({
          ok: true,
          superseded: true,
          photoUrl: current?.hero_photo_url ? String(current.hero_photo_url) : url,
          backend: "url",
        });
      }
      return NextResponse.json({ ok: true, photoUrl: url, backend: "url" });
    }

    if (body.action === "clear_logo") {
      const venue = await getDirectoryVenue(body.id!);
      const existing = venue?.logo_url ? String(venue.logo_url) : null;
      if (existing) await deleteVenuePhotoObject({ photoUrl: existing });
      await setVenueLogo(body.id!, null);
      return NextResponse.json({ ok: true, logoUrl: null });
    }

    if (body.action === "set_logo_url") {
      const url = String(body.logoUrl ?? "").trim();
      if (!url) return jsonError("Paste a logo URL or upload a file.", 400);
      if (!validAssetUrl(url)) return jsonError("Logo URL must be http(s) or a /photos/ path.", 400);
      await setVenueLogo(body.id!, url);
      return NextResponse.json({ ok: true, logoUrl: url, backend: "url" });
    }

    if (body.action === "clear_gallery_item") {
      const index = Number(body.galleryIndex);
      if (!Number.isInteger(index)) return jsonError("Choose a gallery photo.", 400);
      const { removed, gallery } = await removeVenueGalleryItem(body.id!, index);
      if (removed) await deleteVenuePhotoObject({ photoUrl: removed });
      return NextResponse.json({ ok: true, gallery });
    }

    if (body.action === "set_gallery_url") {
      const url = String(body.galleryUrl ?? "").trim();
      if (!url) return jsonError("Paste a gallery photo URL or upload a file.", 400);
      if (!validAssetUrl(url)) return jsonError("Gallery URL must be http(s) or a /photos/ path.", 400);
      const gallery = await putVenueGalleryItem(body.id!, url);
      return NextResponse.json({ ok: true, gallery, backend: "url" });
    }

    if (body.action === "clear_gallery") {
      if (!body.id || !UUID.test(body.id)) return jsonError("Choose a venue.", 400);
      const venue = await getDirectoryVenue(body.id);
      for (const url of normalizeGallery(venue?.gallery)) await deleteVenuePhotoObject({ photoUrl: url });
      await setVenueGallery(body.id, []);
      return NextResponse.json({ ok: true, gallery: [] });
    }

    if (body.action && body.action !== "save") {
      return jsonError("Unknown action.", 400);
    }

    const id = await saveDirectoryVenue({
      id: body.id,
      name: String(body.name ?? ""),
      neighborhood: String(body.neighborhood ?? ""),
      city: body.city,
      priority: body.priority === undefined ? undefined : body.priority === true,
      // undefined keeps the stored status on edit; new venues default to active.
      active: body.active === undefined ? undefined : body.active !== false,
      officialUrl: body.officialUrl,
      address: body.address,
      instagram: body.instagram,
      description: body.description,
      contactName: body.contactName,
      phone: body.phone,
      businessEmail: body.businessEmail,
      hoursText: body.hoursText,
      music: body.music,
      placeCategories: body.placeCategories,
      operatingHours: body.operatingHours,
      logoUrl: body.logoUrl,
      gallery: body.gallery,
    });
    if (body.address !== undefined) {
      try {
        await pinSavedVenue(id);
      } catch {
        // A geocoder miss keeps the previous pin. The address itself is already saved.
      }
    }
    after(() => scheduleVenueSaved(id));
    return NextResponse.json({ ok: true, id });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Could not save the venue.", 400);
  }
}
