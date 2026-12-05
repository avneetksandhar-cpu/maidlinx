import Image from "next/image";
import Link from "next/link";

/** Official portrait mark. Width follows the artwork so the header mark stays slim. */
const MARK = { src: "/brand/logo.png", w: 609, h: 908 } as const;

export function WingmanMark({ size = 32, priority = false }: { size?: number; priority?: boolean }) {
  const height = size;
  const width = Math.max(18, Math.round((size * MARK.w) / MARK.h));
  return (
    <Image
      src={MARK.src}
      alt="Wingman"
      width={width}
      height={height}
      priority={priority}
      className="shrink-0 object-contain"
      style={{ width, height }}
    />
  );
}

export function WingmanNav({ size = 32 }: { size?: number }) {
  return (
    <Link href="/discover" className="flex items-center gap-2" aria-label="Discover">
      <WingmanMark size={size} priority />
      <span className="text-[12px] font-semibold tracking-[0.24em]">WINGMAN</span>
    </Link>
  );
}
