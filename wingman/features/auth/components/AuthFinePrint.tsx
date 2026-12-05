import Link from "next/link";

const LINKS = [
  { href: "/legal/terms", label: "Terms" },
  { href: "/legal/privacy", label: "Privacy" },
  { href: "/about", label: "About" },
];

/** Sits after the form. Auth screens have no tab bar, so this is not fixed over the fields. */
export function AuthFinePrint() {
  return (
    <p className="mt-auto px-1 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-10 text-center text-[10px] leading-4 text-[#C8C0B4]/80">
      {LINKS.map((link, index) => (
        <span key={link.href}>
          {index > 0 ? <span className="px-1">·</span> : null}
          <Link href={link.href} className="underline-offset-2 hover:underline">
            {link.label}
          </Link>
        </span>
      ))}
    </p>
  );
}
