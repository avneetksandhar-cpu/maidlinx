/** Mobile-first transactional HTML. Brand: dark + pink accent; logo from production origin. */

export const WINGMAN_BRAND = {
  bg: "#050508",
  surface: "#121216",
  text: "#ffffff",
  muted: "#c8c0b4",
  pink: "#ff2b8a",
  border: "#1d2430",
  logoUrl: "https://wingman-app.com/brand/logo.png",
  siteUrl: "https://wingman-app.com",
} as const;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function wingmanEmailLayout(input: {
  preheader: string;
  title: string;
  paragraphs: string[];
  cta?: { label: string; url: string };
  footerNote?: string;
}): { html: string; text: string } {
  const paragraphs = input.paragraphs.map((p) => escapeHtml(p));
  const title = escapeHtml(input.title);
  const preheader = escapeHtml(input.preheader);
  const footerNote = escapeHtml(input.footerNote ?? "Wingman — Miami nights, booked.");
  const cta =
    input.cta && input.cta.url
      ? {
          label: escapeHtml(input.cta.label),
          url: escapeHtml(input.cta.url),
        }
      : null;

  const textParts = [input.title, "", ...input.paragraphs];
  if (input.cta?.url) textParts.push("", `${input.cta.label}: ${input.cta.url}`);
  textParts.push("", input.footerNote ?? "Wingman — Miami nights, booked.");

  const paragraphHtml = paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${WINGMAN_BRAND.muted};">${p}</p>`,
    )
    .join("");

  const ctaHtml = cta
    ? `<p style="margin:28px 0 8px;">
        <a href="${cta.url}" style="display:inline-block;background:${WINGMAN_BRAND.pink};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px;">
          ${cta.label}
        </a>
      </p>
      <p style="margin:0 0 8px;font-size:12px;line-height:1.4;color:${WINGMAN_BRAND.muted};word-break:break-all;">${cta.url}</p>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background:${WINGMAN_BRAND.bg};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${WINGMAN_BRAND.bg};padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:${WINGMAN_BRAND.surface};border:1px solid ${WINGMAN_BRAND.border};border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 24px 8px;text-align:center;">
              <a href="${WINGMAN_BRAND.siteUrl}" style="text-decoration:none;">
                <img src="${WINGMAN_BRAND.logoUrl}" alt="Wingman" width="72" height="108" style="display:inline-block;border:0;height:auto;max-width:72px;" />
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 24px 28px;">
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.25;color:${WINGMAN_BRAND.text};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">${title}</h1>
              <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
                ${paragraphHtml}
                ${ctaHtml}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px 24px;border-top:1px solid ${WINGMAN_BRAND.border};">
              <p style="margin:0;font-size:12px;line-height:1.45;color:${WINGMAN_BRAND.muted};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">${footerNote}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { html, text: textParts.join("\n") };
}

export function bookingConfirmationCopy(input: {
  reference: string;
  experience: string;
  whenMiami: string;
  guestCount: number;
  amountPaid: string;
  link: string;
  hostName?: string | null;
}) {
  const people = input.guestCount === 1 ? "1 person" : `${input.guestCount} people`;
  const paragraphs = [
    `Reference ${input.reference}`,
    input.experience,
    `${input.whenMiami} · Miami`,
    people,
    `Paid ${input.amountPaid}`,
  ];
  if (input.hostName) paragraphs.push(`Host: ${input.hostName}`);
  paragraphs.push("Open your booking for night-of details.");
  return wingmanEmailLayout({
    preheader: `Booking ${input.reference} is confirmed.`,
    title: "Your Wingman booking is confirmed",
    paragraphs,
    cta: { label: "View booking", url: input.link },
  });
}

export type BookingEmailDetails = {
  reference: string;
  experience: string;
  venueName?: string | null;
  venueAddress?: string | null;
  whenMiami?: string | null;
  guestCount?: number | null;
  amountText?: string | null;
  inclusions?: string | null;
  supportUrl?: string | null;
};

function detailLines(d: BookingEmailDetails): string[] {
  const lines = [`Booking reference: ${d.reference}`, d.experience];
  if (d.venueName) lines.push(d.venueAddress ? `${d.venueName} · ${d.venueAddress}` : d.venueName);
  if (d.whenMiami) lines.push(`${d.whenMiami} · Miami time`);
  if (d.guestCount) lines.push(d.guestCount === 1 ? "1 guest" : `${d.guestCount} guests`);
  if (d.amountText) lines.push(`Amount: ${d.amountText}`);
  if (d.inclusions?.trim()) lines.push(`Included: ${d.inclusions.trim().slice(0, 400)}`);
  return lines;
}

export function paymentConfirmationCopy(input: {
  pass?: string | null;
  link: string;
  details?: BookingEmailDetails | null;
}) {
  const paragraphs = [
    "Your payment is recorded.",
    ...(input.details
      ? detailLines(input.details)
      : [input.pass ? `Booking reference: ${input.pass}` : "Your booking reference is in the app."]),
    "Payment confirms your booking request only. Venue confirmation is separate and we will email you again when it is confirmed.",
    "Bring a valid government-issued photo ID upon arrival where required (21+). Wingman does not collect ID uploads online.",
    "A Wingman is not assigned until a separate assignment is made.",
  ];
  if (input.details?.supportUrl) paragraphs.push(`Questions? Support: ${input.details.supportUrl}`);
  return wingmanEmailLayout({
    preheader: "Wingman payment received.",
    title: "Payment received",
    paragraphs,
    cta: { label: "Open bookings", url: input.link },
  });
}

export function venueStatusCopy(input: {
  kind: "confirmed" | "declined";
  details: BookingEmailDetails;
  link: string;
}) {
  if (input.kind === "confirmed") {
    return wingmanEmailLayout({
      preheader: `Booking ${input.details.reference} is confirmed.`,
      title: "Your reservation is confirmed",
      paragraphs: [
        ...detailLines(input.details),
        "The venue has confirmed this reservation. Show your booking reference on arrival.",
        "Bring a valid government-issued photo ID (21+).",
        ...(input.details.supportUrl ? [`Need to change something? Support: ${input.details.supportUrl}`] : []),
      ],
      cta: { label: "View booking", url: input.link },
    });
  }
  return wingmanEmailLayout({
    preheader: `Update on booking ${input.details.reference}.`,
    title: "We could not confirm your reservation",
    paragraphs: [
      ...detailLines(input.details),
      "The venue could not confirm this reservation. Our team will contact you about next steps. Nothing else is needed from you right now.",
      ...(input.details.supportUrl ? [`Support: ${input.details.supportUrl}`] : []),
    ],
    cta: { label: "View booking", url: input.link },
  });
}

export function refundCopy(input: {
  details: BookingEmailDetails;
  refundText: string;
  full: boolean;
  link: string;
}) {
  return wingmanEmailLayout({
    preheader: `Refund issued for ${input.details.reference}.`,
    title: input.full ? "Your refund has been issued" : "A partial refund has been issued",
    paragraphs: [
      `Refund: ${input.refundText} to your original payment method.`,
      "Depending on your bank it can take several business days to appear.",
      ...detailLines(input.details),
      ...(input.details.supportUrl ? [`Questions? Support: ${input.details.supportUrl}`] : []),
    ],
    cta: { label: "View booking", url: input.link },
  });
}

export function cancellationCopy(input: {
  reference: string;
  experience: string;
  link: string;
}) {
  return wingmanEmailLayout({
    preheader: `Booking ${input.reference} was cancelled.`,
    title: "Booking cancelled",
    paragraphs: [
      `Reference ${input.reference}`,
      input.experience,
      "This booking is closed. If you need help, reply from your account support page.",
    ],
    cta: { label: "View account", url: input.link },
  });
}

export function adminBookingNoticeCopy(input: {
  reference: string;
  experience: string;
  whenMiami: string;
  guestCount: number;
  link: string;
}) {
  const people = input.guestCount === 1 ? "1 person" : `${input.guestCount} people`;
  return wingmanEmailLayout({
    preheader: `Confirmed booking ${input.reference}`,
    title: "New confirmed booking",
    paragraphs: [
      `Confirmed booking ${input.reference}`,
      input.experience,
      `${input.whenMiami} · Miami`,
      people,
    ],
    cta: { label: "Open booking", url: input.link },
  });
}

export function passwordResetCopy(input: { url: string; minutes: number }) {
  return wingmanEmailLayout({
    preheader: "Reset your Wingman password.",
    title: "Reset your password",
    paragraphs: [
      `Use this link to choose a new password. It expires in ${input.minutes} minutes and works once.`,
      "If you did not ask for this, you can ignore this email.",
    ],
    cta: { label: "Choose a new password", url: input.url },
  });
}

export function emailVerificationCopy(input: { url: string }) {
  return wingmanEmailLayout({
    preheader: "Confirm your Wingman email.",
    title: "Verify your email",
    paragraphs: [
      "Confirm this inbox for your Wingman account. This does not verify your identity.",
      "The link expires in 24 hours and works once.",
    ],
    cta: { label: "Verify email", url: input.url },
  });
}
