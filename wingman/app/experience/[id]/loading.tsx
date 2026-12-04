export default function Loading() {
  return (
    <main className="min-h-screen bg-[#09090D]" aria-hidden>
      <div className="aspect-[4/3] animate-pulse bg-white/[0.06]" />
      <div className="mx-auto max-w-md px-4 pt-6">
        <div className="h-8 w-3/4 animate-pulse rounded bg-white/[0.06]" />
        <div className="mt-3 h-4 w-1/2 animate-pulse rounded bg-white/[0.04]" />
      </div>
    </main>
  );
}
