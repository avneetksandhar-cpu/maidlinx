export default function Loading() {
  return (
    <main className="mx-auto min-h-dvh max-w-[430px] bg-[#09090D] px-4 pt-16" aria-hidden>
      <div className="h-8 w-48 animate-pulse rounded bg-white/[0.06]" />
      <div className="mt-4 h-12 animate-pulse rounded-2xl bg-white/[0.04]" />
      <div className="mt-6 h-44 animate-pulse rounded-2xl bg-white/[0.06]" />
    </main>
  );
}
