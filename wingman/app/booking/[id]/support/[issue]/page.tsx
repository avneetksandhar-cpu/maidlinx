"use client";

import { ArrowLeft } from "lucide-react";
import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

const copy: Record<string, { title: string; prompt: string; urgent?: boolean }> = {
  unsafe: { title: "I feel unsafe", prompt: "Tell Wingman what’s happening.", urgent: true },
  "cant-reach": { title: "I can’t reach my Wingman", prompt: "What have you already tried?" },
  "no-show": { title: "My Wingman didn’t show", prompt: "What happened at the meeting time?" },
  payment: { title: "Payment problem", prompt: "What looks wrong on the charge?" },
  venue: { title: "Venue problem", prompt: "What happened at the venue?" },
  other: { title: "Something else", prompt: "Tell us what happened." },
};

export default function SupportIssuePage() {
  const router = useRouter();
  const params = useParams();
  const bookingId = String(params.id ?? "");
  const issueId = String(params.issue ?? "");
  const issue = copy[issueId];
  const [notes, setNotes] = useState("");
  const [shareLocation, setShareLocation] = useState(false);
  const [messaged, setMessaged] = useState<"yes" | "no" | "">("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (!issue) return;
    const text = notes.trim();
    if (text.length < 8) {
      setError("Add a few words so support can read what happened.");
      return;
    }
    setBusy(true);
    setError("");
    let where = "";
    if (shareLocation && navigator.geolocation) {
      where = await new Promise<string>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (position) => resolve(` Location shared: ${position.coords.latitude.toFixed(4)}, ${position.coords.longitude.toFixed(4)}.`),
          () => resolve(" Location was requested and not available."),
          { timeout: 8000 },
        );
      });
    }
    const reached = messaged ? ` Messaged Wingman: ${messaged}.` : "";
    const response = await fetch("/api/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: bookingId,
        category: issue.title,
        details: `${issue.urgent ? "URGENT. " : ""}${text}${reached}${where}`,
      }),
    });
    const payload = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "Could not file this report.");
      return;
    }
    setSent(true);
  }

  if (!issue) {
    return (
      <main className="min-h-screen bg-[#050507] px-5 py-16 text-white">
        <p>That help topic is not on file.</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#050507] pb-10 text-white">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#050507]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-4">
          <button type="button" onClick={() => router.push(`/booking/${bookingId}/support`)} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05]" aria-label="Back">
            <ArrowLeft size={17} />
          </button>
          <p className="text-sm font-semibold">Help & Safety</p>
          <Image src="/brand/logo.png" alt="Wingman" width={32} height={32} />
        </div>
      </header>
      <section className="mx-auto max-w-md px-4 pt-6">
        <p className="text-xs uppercase tracking-[0.08em] text-[#FF2478]">{issue.urgent ? "Urgent" : "Report"}</p>
        <h1 className="mt-2 text-2xl font-semibold">{issue.title}</h1>
        {issue.urgent ? (
          <a href="tel:911" className="mt-5 flex w-full items-center justify-center rounded-xl bg-[#FF2478] py-4 text-sm font-semibold">
            Call 911
          </a>
        ) : null}
        {issueId === "no-show" || issueId === "cant-reach" ? (
          <div className="mt-6">
            <p className="text-sm font-semibold">Have you tried messaging them?</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setMessaged("yes")} className={`rounded-xl border py-3 text-sm ${messaged === "yes" ? "border-[#FF2478] bg-[#FF2478]/10" : "border-white/10"}`}>Yes</button>
              <button type="button" onClick={() => setMessaged("no")} className={`rounded-xl border py-3 text-sm ${messaged === "no" ? "border-[#FF2478] bg-[#FF2478]/10" : "border-white/10"}`}>No</button>
            </div>
          </div>
        ) : null}
        <label className="mt-6 block text-sm font-semibold" htmlFor="notes">{issue.prompt}</label>
        <textarea id="notes" value={notes} onChange={(event) => setNotes(event.target.value)} rows={5} className="mt-3 w-full rounded-xl border border-white/10 bg-[#0D0D11] px-4 py-3 text-sm outline-none" />
        {issue.urgent ? (
          <button type="button" onClick={() => setShareLocation((value) => !value)} className="mt-4 flex w-full items-center justify-between rounded-xl border border-white/10 px-4 py-3 text-sm">
            Share current location
            <span>{shareLocation ? "On" : "Off"}</span>
          </button>
        ) : null}
        {error ? <p className="mt-4 text-sm text-white/70">{error}</p> : null}
        {sent ? <p className="mt-4 text-sm">Report saved. Status: open.</p> : null}
        <button type="button" disabled={busy || sent} onClick={() => void submit()} className="mt-6 w-full rounded-xl bg-[#FF2478] py-4 text-sm font-semibold disabled:opacity-40">
          {busy ? "Sending" : "Contact Wingman support"}
        </button>
        <p className="mt-3 text-xs leading-5 text-white/35">This saves an open incident on the booking. It does not dispatch emergency services or assign another Wingman.</p>
      </section>
    </main>
  );
}
