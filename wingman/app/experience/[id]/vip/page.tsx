import Link from "next/link";

export default async function VipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="flex min-h-[100dvh] flex-col bg-[#050507] px-5 text-white">
      <Link href={`/experience/${id}`} className="py-5 text-[11px] tracking-[0.16em] text-white/40">
        BACK
      </Link>
      <p className="font-mono text-[11px] tracking-[0.16em] text-[#FF2478]">VIP TABLE</p>
      <h1 className="mt-4 text-4xl font-semibold tracking-[-0.04em]">No table map yet.</h1>
      <p className="mt-4 max-w-sm text-sm leading-6 text-white/55">
        Wingman does not have a floor plan, available tables, or a minimum spend for this room. Nothing is added to the cart.
      </p>
    </main>
  );
}
