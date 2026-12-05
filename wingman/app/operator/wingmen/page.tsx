"use client";

import { PersonCard, PersonCardSkeleton, PeopleFilters, PeopleSearch, peoplePageClass } from "@/features/admin/people-ui";
import { readListMemory, writeListMemory } from "@/features/admin/people-list-state";
import { matchesWingman, wingmanStatus, type Wingman, type WingmanFilter } from "@/features/admin/wingman-model";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

export default function OperatorWingmenPage() {
  const [rows, setRows] = useState<Wingman[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<WingmanFilter>("all");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState("");
  const memory = useRef({ q: "", filter: "all" as WingmanFilter });

  function remember(next = memory.current, scroll = window.scrollY) {
    memory.current = next;
    writeListMemory("wingmen", { q: next.q, filter: next.filter, page: 1, scroll });
  }

  function load(quiet = false) {
    void fetch("/api/operator/wingmen", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Wingmen are unavailable.");
        return response.json() as Promise<{ wingmen: Wingman[] }>;
      })
      .then((payload) => {
        setRows(payload.wingmen ?? []);
        setError("");
        setLoading(false);
      })
      .catch((reason: unknown) => {
        setLoading(false);
        if (!quiet) setError(reason instanceof Error ? reason.message : "Wingmen are unavailable.");
      });
  }

  useEffect(() => {
    const saved = readListMemory("wingmen");
    const q = saved?.q ?? "";
    const nextFilter = saved?.filter === "available" || saved?.filter === "pending" ? saved.filter : "all";
    memory.current = { q, filter: nextFilter };
    setQuery(q);
    setFilter(nextFilter);
    load();
    const y = saved?.scroll ?? 0;
    const restore = () => window.scrollTo(0, y);
    requestAnimationFrame(restore);
    const timer = window.setTimeout(restore, 250);
    const onScroll = () => remember(memory.current, window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLiveCatalog(() => load(true));

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      const full = [row.account_first_name, row.account_last_name].filter(Boolean).join(" ").toLowerCase();
      return (
        matchesWingman(row, filter) &&
        (needle === "" ||
          row.display_name.toLowerCase().includes(needle) ||
          full.includes(needle) ||
          (row.account_email ?? "").toLowerCase().includes(needle))
      );
    });
  }, [rows, query, filter]);

  const emptyCopy = query.trim() || filter !== "all" ? "No Wingmen match." : "No Wingmen yet.";

  return (
    <main data-people-screen="wingmen" className={peoplePageClass}>
      <h1 className="text-[32px] font-bold tracking-[-0.03em]">Wingmen</h1>
      <form onSubmit={(event: FormEvent) => event.preventDefault()}>
        <PeopleSearch
          value={query}
          onChange={(value) => {
            setQuery(value);
            remember({ q: value, filter });
          }}
          placeholder="Search Wingmen"
          label="Search Wingmen"
        />
      </form>
      <PeopleFilters
        value={filter}
        onChange={(key) => {
          const next = key === "available" || key === "pending" ? key : "all";
          setFilter(next);
          remember({ q: query, filter: next }, 0);
        }}
        options={[
          { key: "all", label: "All" },
          { key: "available", label: "Available" },
          { key: "pending", label: "Pending" },
        ]}
      />
      {error ? <p className="mt-4 text-[14px] text-[#F3B4C4]">{error}</p> : null}
      {!loading && visible.length === 0 && !error ? <p className="mt-8 text-[15px] text-[#B7D4EE]">{emptyCopy}</p> : null}
      <ul className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {loading && rows.length === 0
          ? [0, 1].map((item) => (
              <li key={item}>
                <PersonCardSkeleton />
              </li>
            ))
          : null}
        {visible.map((row) => (
          <li key={row.id}>
            <PersonCard
              name={row.display_name}
              role="Wingman"
              photoUrl={row.photo_url}
              profileId={row.id}
              href={`/operator/wingmen/${row.id}`}
              editHref={`/operator/wingmen/${row.id}/edit`}
              status={wingmanStatus(row)}
            />
          </li>
        ))}
      </ul>
      <button type="button" className="mt-6 text-[14px] font-semibold text-[#8FD0FF]" onClick={() => setCreating((open) => !open)}>
        {creating ? "Close" : "Create a pending profile"}
      </button>
      {creating ? (
        <form
          className="mt-3 max-w-xl rounded-[24px] border border-[#7EC8FF]/35 bg-[#0B4C86]/70 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              const response = await fetch("/api/operator/wingmen", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "create", email, displayName }),
              });
              const payload = (await response.json()) as { error?: string; created?: boolean };
              setMessage(response.ok ? (payload.created ? "Pending profile created. It is not verified." : "A profile already exists and was left unchanged.") : payload.error ?? "That did not save.");
              if (response.ok) load();
            })();
          }}
        >
          <p className="text-[13px] text-[#B7D4EE]">Links an existing account. This does not verify anyone or change approval.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Account email" aria-label="Account email" className="h-12 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-[14px] text-white outline-none" />
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Name customers should see" aria-label="Name customers should see" className="h-12 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-3 text-[14px] text-white outline-none" />
          </div>
          <button type="submit" className="mt-3 h-12 rounded-2xl bg-gradient-to-r from-[#3EC6FF] to-[#1A56F0] px-4 text-[14px] font-semibold text-white">
            Create pending profile
          </button>
          {message ? <p className="mt-2 text-[13px]">{message}</p> : null}
        </form>
      ) : null}
    </main>
  );
}
