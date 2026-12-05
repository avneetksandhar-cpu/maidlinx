export type MailResult =
  | { sent: true; messageId: string }
  | { sent: false; reason: "not_configured" | "provider_error" };

export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
}

async function postOnce(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<MailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) return { sent: false, reason: "not_configured" };
  const payload: Record<string, unknown> = {
    from,
    to: [input.to],
    subject: input.subject,
    text: input.text,
  };
  if (input.html?.trim()) payload.html = input.html;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  let messageId = "";
  try {
    const body = (await response.json()) as { id?: string };
    messageId = typeof body.id === "string" ? body.id : "";
  } catch {
    messageId = "";
  }
  if (!response.ok || !messageId) return { sent: false, reason: "provider_error" };
  return { sent: true, messageId };
}

export async function sendAccountEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<MailResult> {
  try {
    const first = await postOnce(input);
    if (first.sent || first.reason === "not_configured") return first;
    return await postOnce(input);
  } catch {
    try {
      return await postOnce(input);
    } catch {
      return { sent: false, reason: "provider_error" };
    }
  }
}
