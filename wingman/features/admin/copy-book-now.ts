import { productionBookNowUrl } from "@/lib/events/phone-desk";

export type BookNowCopyResult = {
  copied: boolean;
  url: string;
};

/**
 * Copy the production customer URL with the clipboard API.
 * `copied` is true only after `clipboard.writeText` resolves.
 * A missing API or a rejected write leaves the URL for a manual copy.
 */
export async function copyProductionBookNow(eventId: string): Promise<BookNowCopyResult> {
  const url = productionBookNowUrl(eventId);
  const write = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  if (!write) return { copied: false, url };
  try {
    await write(url);
    return { copied: true, url };
  } catch {
    return { copied: false, url };
  }
}
