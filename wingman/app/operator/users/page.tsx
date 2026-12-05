"use client";

import { PersonCard, PersonCardSkeleton, PeopleFilters, PeopleSearch, peoplePageClass } from "@/features/admin/people-ui";
import { readListMemory, writeListMemory } from "@/features/admin/people-list-state";
import { useLiveCatalog } from "@/lib/discover/live-catalog";
import { FormEvent, useEffect, useRef, useState } from "react";

type UserRow = {
  id: string;
  name: string;
  displayName?: string | null;
  fullName?: string | null;
  status: "Active" | "Suspended";
  photoUrl?: string | null;
};

const PAGE_SIZE = 12;

export default function OperatorUsersPage() {
  const [rows, setRows] = useState<UserRow[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active">("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const searchTimer = useRef<number | null>(null);
  const memory = useRef({ q: "", filter: "all" as "all" | "active", page: 1 });
  const restoreScroll = useRef(0);

  function remember(next = memory.current, scroll = window.scrollY) {
    memory.current = next;
    writeListMemory("customers", { q: next.q, filter: next.filter, page: next.page, scroll });
  }

  async function load(next: { q?: string; filter?: "all" | "active"; page?: number } = {}, quiet = false) {
    const q = next.q ?? memory.current.q;
    const nextFilter = next.filter ?? memory.current.filter;
    const nextPage = next.page ?? memory.current.page;
    memory.current = { q, filter: nextFilter, page: nextPage };
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (nextFilter === "active") params.set("status", "active");
    params.set("page", String(nextPage));
    params.set("pageSize", String(PAGE_SIZE));
    const response = await fetch(`/api/operator/users?${params.toString()}`, { cache: "no-store" });
    const payload = (await response.json()) as { users?: UserRow[]; total?: number; error?: string };
    if (!response.ok) {
      if (!quiet) setError(payload.error || "Sign in as an operator to manage customers.");
      setLoading(false);
      return;
    }
    setError("");
    setRows(payload.users ?? []);
    setTotal(payload.total ?? payload.users?.length ?? 0);
    setLoading(false);
  }

  useEffect(() => {
    const saved = readListMemory("customers");
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.has("q") || params.has("status") || params.has("page");
    const q = fromUrl ? (params.get("q") ?? "") : (saved?.q ?? "");
    const nextFilter = (fromUrl ? params.get("status") === "active" : saved?.filter === "active") ? "active" : "all";
    const nextPage = Math.max(1, Number((fromUrl ? params.get("page") : saved?.page) || 1) || 1);
    restoreScroll.current = saved?.scroll ?? 0;
    memory.current = { q, filter: nextFilter, page: nextPage };
    setQuery(q);
    setFilter(nextFilter);
    setPage(nextPage);
    void load({ q, filter: nextFilter, page: nextPage }).then(() => {
      const y = restoreScroll.current;
      requestAnimationFrame(() => window.scrollTo(0, y));
      window.setTimeout(() => window.scrollTo(0, y), 250);
    });
    const onScroll = () => remember(memory.current, window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLiveCatalog(() => {
    void load({}, true);
  });

  function search(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    remember({ q: query, filter, page: 1 }, 0);
    void load({ q: query, filter, page: 1 });
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const empty = !loading && rows.length === 0 && !error;
  const emptyCopy = query.trim() || filter === "active" ? "No customers match." : "No customers yet.";

  return (
    <main data-people-screen="customers" className={peoplePageClass}>
      <h1 className="text-[32px] font-bold tracking-[-0.03em]">Customers</h1>
      <form onSubmit={search}>
        <PeopleSearch
          value={query}
          onChange={(value) => {
            setQuery(value);
            if (searchTimer.current) window.clearTimeout(searchTimer.current);
            searchTimer.current = window.setTimeout(() => {
              setPage(1);
              remember({ q: value, filter, page: 1 }, 0);
              window.scrollTo(0, 0);
              void load({ q: value, filter, page: 1 });
            }, 250);
          }}
          placeholder="Search customers"
          label="Search customers."
        />
      </form>
      <PeopleFilters
        value={filter}
        onChange={(key) => {
          const next = key === "active" ? "active" : "all";
          setFilter(next);
          setPage(1);
          remember({ q: query, filter: next, page: 1 }, 0);
          void load({ q: query, filter: next, page: 1 });
        }}
        options={[
          { key: "all", label: "All" },
          { key: "active", label: "Active" },
        ]}
      />
      {error ? <p className="mt-4 text-[14px] text-[#F3B4C4]">{error}</p> : null}
      {empty ? <p className="mt-8 text-[15px] text-[#B7D4EE]">{emptyCopy}</p> : null}
      <ul className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {loading && rows.length === 0
          ? [0, 1].map((item) => (
              <li key={item}>
                <PersonCardSkeleton />
              </li>
            ))
          : null}
        {rows.map((row) => {
          const name = (row.fullName || "").trim() || (row.displayName || "").trim() || row.name;
          return (
            <li key={row.id}>
              <PersonCard
                name={name}
                role="Customer"
                photoUrl={row.photoUrl}
                profileId={row.id}
                href={`/operator/users/${row.id}`}
                editHref={`/operator/users/${row.id}/edit`}
                status={row.status === "Suspended" ? { label: "Suspended", tone: "pink" } : null}
              />
            </li>
          );
        })}
      </ul>
      {total > PAGE_SIZE ? (
        <div className="mt-5 flex items-center justify-between gap-3 text-[14px]">
          <button
            type="button"
            disabled={page <= 1}
            className="h-12 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-4 font-semibold disabled:opacity-40"
            onClick={() => {
              const next = page - 1;
              setPage(next);
              remember({ q: query, filter, page: next }, 0);
              window.scrollTo(0, 0);
              void load({ q: query, filter, page: next });
            }}
          >
            Previous
          </button>
          <p className="text-[#B7D4EE]">
            {page} of {pages}
          </p>
          <button
            type="button"
            disabled={page >= pages}
            className="h-12 rounded-2xl border border-[#7EC8FF]/35 bg-[#082E58] px-4 font-semibold disabled:opacity-40"
            onClick={() => {
              const next = page + 1;
              setPage(next);
              remember({ q: query, filter, page: next }, 0);
              window.scrollTo(0, 0);
              void load({ q: query, filter, page: next });
            }}
          >
            Next
          </button>
        </div>
      ) : null}
    </main>
  );
}
