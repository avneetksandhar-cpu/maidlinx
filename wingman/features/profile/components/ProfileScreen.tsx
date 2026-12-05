"use client";

import { WingmanMark } from "@/components/brand/WingmanMark";
import { AccountBackdrop, GlowCard, IdentityBadge, ProfileAvatar } from "@/features/profile/neon";
import { useAuth } from "@/hooks/useAuth";
import { isStaff } from "@/lib/auth/permissions";
import { clearCart } from "@/lib/cart/store";
import { legitimateName } from "@/lib/host/fields";
import {
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Crown,
  Headphones,
  Heart,
  LayoutDashboard,
  LogOut,
  MapPin,
  SlidersHorizontal,
  UserRound,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

type Profile = {
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  city: string | null;
  photoUrl: string | null;
  pendingEmail: string | null;
  memberSince: string | null;
  verified: boolean;
  profileComplete?: boolean;
};

type LiveStats = {
  bookings: number;
  upcoming: number;
  spentLiveCents: number;
};

export function ProfileScreen() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [stats, setStats] = useState<LiveStats | null>(null);
  const [statsReady, setStatsReady] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  function load(silent = false) {
    if (!silent) {
      setError("");
      setReady(false);
      setStatsReady(false);
      setStats(null);
    }
    void fetch("/api/account/me", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          router.replace("/auth?next=%2Fprofile");
          return null;
        }
        if (!response.ok) throw new Error("load");
        return response.json() as Promise<{ profile?: Profile }>;
      })
      .then((payload) => {
        if (payload?.profile) setProfile(payload.profile);
      })
      .catch(() => setError("Couldn't load your profile."))
      .finally(() => setReady(true));

    void fetch("/api/account/bookings")
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json() as Promise<{
          bookings?: Array<{ amountCents?: number | null; paymentStatus?: string | null }>;
          upcoming?: unknown[];
        }>;
      })
      .then((payload) => {
        if (!payload) return;
        const bookings = payload.bookings ?? [];
        const spentLiveCents = bookings.reduce((sum, row) => {
          if (row.paymentStatus !== "paid") return sum;
          return sum + (typeof row.amountCents === "number" && row.amountCents > 0 ? row.amountCents : 0);
        }, 0);
        setStats({
          bookings: bookings.length,
          upcoming: Array.isArray(payload.upcoming) ? payload.upcoming.length : 0,
          spentLiveCents,
        });
      })
      .catch(() => setStats(null))
      .finally(() => setStatsReady(true));
  }

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/auth?next=%2Fprofile");
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user]);

  useLiveCatalog(() => {
    if (user) load(true);
  }, Boolean(user));

  const name =
    legitimateName(profile?.displayName) || [profile?.firstName, profile?.lastName].filter(Boolean).join(" ");

  async function signOut() {
    setSigningOut(true);
    clearCart();
    try {
      await logout();
    } catch {
      // The session cookie is cleared by the server when the request succeeds.
    }
    window.location.assign("/discover");
  }

  return (
    <AccountBackdrop>
      <header className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <Link href="/discover" className="flex items-center gap-2" aria-label="Home">
          <WingmanMark size={28} priority />
          <span className="text-[11px] font-semibold tracking-[0.22em]">WINGMAN</span>
        </Link>
        <Link
          href="/profile/notifications"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-cyan-400/30 text-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.2)]"
          aria-label="Notifications"
        >
          <Bell size={18} />
        </Link>
      </header>

      <div className="px-4 pt-6">
        {!ready && !error ? (
          <div aria-hidden>
            <div className="flex items-center gap-4">
              <div className="h-[72px] w-[72px] animate-pulse rounded-full bg-white/10" />
              <div className="h-6 w-40 animate-pulse rounded bg-white/10" />
            </div>
            <div className="mt-6 h-28 animate-pulse rounded-2xl bg-white/5" />
          </div>
        ) : null}
        {error ? (
          <div className="py-16 text-center">
            <p className="text-sm text-white/70">{error}</p>
            <button type="button" onClick={() => load()} className="mt-4 h-11 rounded-full bg-gradient-to-r from-blue-700 to-cyan-400 px-5 text-sm font-semibold">
              Try Again
            </button>
          </div>
        ) : null}
        {profile && !error ? (
          <>
            <Link href="/profile/personal" className="flex items-center gap-4">
              <ProfileAvatar name={name} photoUrl={profile.photoUrl} size={84} />
              <div className="min-w-0">
                <h1 className="flex items-center gap-1.5 truncate text-[22px] font-semibold leading-tight">
                  <span className="truncate">{name || "Add your name"}</span>
                  {profile.verified ? (
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-cyan-400 text-[#041018]" aria-label="Identity checked">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  ) : null}
                </h1>
                <p className="mt-1 flex items-center gap-1 text-sm text-[#8BA3C7]">
                  <MapPin size={12} className="text-cyan-300" />
                  {profile.city || "Add your city"}
                </p>
                {profile.verified ? (
                  <span className="mt-2 inline-flex">
                    <IdentityBadge verified />
                  </span>
                ) : null}
              </div>
            </Link>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <Stat icon={<CalendarDays size={16} />} label="Bookings" value={countLabel(statsReady, stats?.bookings)} />
              <Stat icon={<Clock size={16} />} label="Upcoming" value={countLabel(statsReady, stats?.upcoming)} />
              <Stat icon={<Wallet size={16} />} label="Total spent" value={statsReady && stats ? money(stats.spentLiveCents) : "—"} />
              <Stat icon={<Crown size={16} />} label="Member since" value={memberSince(profile.memberSince)} />
            </div>

            <div className="mt-4 grid grid-cols-4 gap-2">
              <Quick href="/bookings" label="Bookings" icon={<CalendarDays size={18} />} />
              <Quick href="/bookings?tab=likes" label="My Likes" icon={<Heart size={18} />} />
              <Quick href="/profile/support" label="Support" icon={<Headphones size={18} />} />
              <Quick href="/profile/preferences" label="Preferences" icon={<SlidersHorizontal size={18} />} />
            </div>

            {profile.pendingEmail ? (
              <Link href="/profile/email" className="mt-4 block text-sm text-cyan-300">
                Finish confirming {profile.pendingEmail}
              </Link>
            ) : null}

            {user && isStaff(user) ? (
              <Link href="/admin" className="mt-5 block">
                <GlowCard className="flex min-h-12 items-center gap-3 border border-[#FF1478]/35 bg-gradient-to-r from-[#1A0A18] to-[#0C1428] px-4 py-3 shadow-[0_0_18px_rgba(255,20,120,0.18)]">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FF1478]/15 text-[#FF1478]">
                    <LayoutDashboard size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Admin Dashboard</span>
                    <span className="mt-0.5 block text-[11px] text-[#8BA3C7]">Staff only — bookings, Event Ops, payments</span>
                  </span>
                  <ChevronRight size={16} className="text-[#FF1478]/80" />
                </GlowCard>
              </Link>
            ) : null}

            <Link href="/profile/account" className={user && isStaff(user) ? "mt-4 block" : "mt-5 block"}>
              <GlowCard className="flex items-center gap-4 p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-semibold leading-tight">Get the most out of Wingman</p>
                  <p className="mt-2 text-sm leading-5 text-[#8BA3C7]">
                    Keep your profile updated, verify your account and start booking.
                  </p>
                </div>
                <WingmanMark size={72} />
              </GlowCard>
            </Link>

            <Link href="/profile/account" className="mt-4 block">
              <GlowCard className="flex min-h-12 items-center gap-3 px-4 py-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full text-cyan-300">
                  <UserRound size={18} />
                </span>
                <span className="min-w-0 flex-1 text-sm font-semibold">My Account</span>
                <ChevronRight size={16} className="text-cyan-300/80" />
              </GlowCard>
            </Link>

            <button
              type="button"
              onClick={() => void signOut()}
              disabled={signingOut}
              className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 to-blue-600 text-sm font-semibold text-white shadow-[0_0_18px_rgba(34,211,238,0.28)] disabled:opacity-40"
            >
              {signingOut ? "Signing out" : "Logout"}
              <LogOut size={16} />
            </button>
          </>
        ) : null}
      </div>
    </AccountBackdrop>
  );
}

function countLabel(ready: boolean, value: number | undefined) {
  if (!ready || value == null) return "—";
  return String(value);
}

function money(cents: number) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function memberSince(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <GlowCard className="px-3 py-3">
      <div className="text-cyan-300">{icon}</div>
      <p className="mt-2 text-lg font-semibold">{value}</p>
      <p className="text-[11px] text-[#8BA3C7]">{label}</p>
    </GlowCard>
  );
}

function Quick({ href, label, icon }: { href: string; label: string; icon: ReactNode }) {
  return (
    <Link
      href={href}
      className="flex min-h-[72px] flex-col items-center justify-center gap-2 rounded-2xl border border-cyan-400/25 bg-[#0C1428] text-[10px] font-medium text-[#D6E4F5] shadow-[0_0_16px_rgba(34,211,238,0.1)]"
    >
      <span className="text-cyan-300">{icon}</span>
      {label}
    </Link>
  );
}
