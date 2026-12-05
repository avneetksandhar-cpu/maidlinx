"use client";

import { ArrowLeft, Building2, ChevronRight, CreditCard, HelpCircle, MapPin, MessageCircle, ShieldAlert, UserX } from "lucide-react";
import Image from "next/image";
import { useParams, useRouter } from "next/navigation";

const issues = [
  { id: "unsafe", title: "I feel unsafe", description: "Contact emergency services first, then tell Wingman.", icon: ShieldAlert, urgent: true },
  { id: "cant-reach", title: "I can’t reach my Wingman", description: "Send a report so this night is on record.", icon: UserX },
  { id: "no-show", title: "My Wingman didn’t show", description: "Report a no-show. A replacement is not assigned from here.", icon: MapPin },
  { id: "payment", title: "Payment problem", description: "Questions about the charge. A refund is not issued from here.", icon: CreditCard },
  { id: "venue", title: "Venue problem", description: "Entry, the reservation, or the venue.", icon: Building2 },
  { id: "other", title: "Something else", description: "Tell us what happened.", icon: HelpCircle },
];

export default function SupportPage() {
  const router = useRouter();
  const params = useParams();
  const bookingId = String(params.id ?? "");

  return (
    <main className="min-h-screen bg-[#050507] pb-10 text-white">
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#050507]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-4">
          <button type="button" onClick={() => router.push(`/booking/${bookingId}`)} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.05]" aria-label="Back">
            <ArrowLeft size={17} />
          </button>
          <p className="text-sm font-semibold">Help & Safety</p>
          <Image src="/brand/logo.png" alt="Wingman" width={32} height={32} />
        </div>
      </header>

      <section className="mx-auto max-w-md px-4 pt-6">
        <p className="text-xs uppercase tracking-[0.08em] text-[#FF2478]">Booking support</p>
        <h1 className="mt-2 text-2xl font-semibold">What do you need help with?</h1>
        <p className="mt-2 text-sm leading-6 text-white/40">Choose the option that best matches what’s happening.</p>

        <div className="mt-6 rounded-2xl border border-[#FF2478]/30 bg-[#FF2478]/10 p-4">
          <div className="flex gap-3">
            <ShieldAlert size={21} className="mt-0.5 shrink-0 text-[#FF2478]" />
            <div>
              <p className="text-sm font-semibold">Immediate danger?</p>
              <p className="mt-1 text-xs leading-5 text-white/50">Call 911 first. Wingman can record what happened to the booking after you are safe.</p>
              <a href="tel:911" className="mt-3 inline-flex rounded-xl bg-[#FF2478] px-4 py-2 text-xs font-semibold">Call 911</a>
            </div>
          </div>
        </div>

        <div className="mt-6 space-y-3">
          {issues.map((issue) => {
            const Icon = issue.icon;
            return (
              <button
                key={issue.id}
                type="button"
                onClick={() => router.push(`/booking/${bookingId}/support/${issue.id}`)}
                className={`flex w-full items-center gap-4 rounded-2xl border p-4 text-left ${issue.urgent ? "border-[#FF2478]/35 bg-[#FF2478]/10" : "border-white/10 bg-[#0D0D11]"}`}
              >
                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${issue.urgent ? "bg-[#FF2478] text-white" : "bg-white/[0.05] text-white/60"}`}>
                  <Icon size={19} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{issue.title}</p>
                  <p className="mt-1 text-xs leading-5 text-white/35">{issue.description}</p>
                </div>
                <ChevronRight size={17} className="shrink-0 text-white/25" />
              </button>
            );
          })}
        </div>

        <div className="mt-7 border-t border-white/10 pt-6">
          <p className="text-xs uppercase tracking-[0.08em] text-white/35">Contact support</p>
          <button
            type="button"
            onClick={() => router.push(`/chat?request=${bookingId}&note=${encodeURIComponent("I need help with tonight.")}`)}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0D0D11] py-4 text-sm font-medium text-white/70"
          >
            <MessageCircle size={16} />
            Chat about this booking
          </button>
          <p className="mt-3 text-xs leading-5 text-white/35">There is no Wingman support phone on file. Use 911 for immediate danger.</p>
        </div>
      </section>
    </main>
  );
}
