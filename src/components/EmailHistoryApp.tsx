"use client";

import { useDeferredValue, useEffect, useState, useTransition } from "react";
import type { CustomerSummary, EmailRecord } from "@/lib/types";

type Viewer = {
  verified: boolean;
  name?: string;
  email?: string;
  simulated?: boolean;
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function statusClass(status: string): string {
  return `status-${status}`;
}

export default function EmailHistoryApp() {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [selected, setSelected] = useState<CustomerSummary | null>(null);
  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [sourceNote, setSourceNote] = useState<string | null>(null);
  const [source, setSource] = useState<"databricks" | "sample">("sample");
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [loadingEmails, setLoadingEmails] = useState(false);

  useEffect(() => {
    void fetch("/api/me")
      .then((res) => res.json())
      .then((data: Viewer) => setViewer(data))
      .catch(() => setViewer({ verified: false }));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    startTransition(() => {
      void (async () => {
        try {
          setError(null);
          const res = await fetch(
            `/api/customers?q=${encodeURIComponent(deferredQuery)}`,
            { signal: controller.signal },
          );
          if (!res.ok) throw new Error(`Customer search failed (${res.status})`);
          const data = await res.json();
          setCustomers(data.customers ?? []);
          setSource(data.source === "databricks" ? "databricks" : "sample");
          setSourceNote(data.message ?? null);
        } catch (err) {
          if ((err as Error).name === "AbortError") return;
          setError((err as Error).message);
        }
      })();
    });
    return () => controller.abort();
  }, [deferredQuery]);

  async function selectCustomer(customer: CustomerSummary) {
    setSelected(customer);
    setLoadingEmails(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/emails?customerId=${encodeURIComponent(customer.customerId)}`,
      );
      if (!res.ok) throw new Error(`Email history failed (${res.status})`);
      const data = await res.json();
      setEmails(data.emails ?? []);
      setSource(data.source === "databricks" ? "databricks" : "sample");
      setSourceNote(data.message ?? null);
    } catch (err) {
      setError((err as Error).message);
      setEmails([]);
    } finally {
      setLoadingEmails(false);
    }
  }

  return (
    <main className="atmosphere min-h-screen text-[var(--fog)]">
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-5 pb-20 pt-8 sm:px-8 lg:px-10">
        <header className="rise-in flex items-start justify-between gap-4">
          <div>
            <p className="brand-mark text-5xl leading-none text-[var(--sand)] sm:text-6xl md:text-7xl">
              Relay
            </p>
            <p className="mt-3 max-w-md text-sm text-[var(--mist)] sm:text-base">
              Look up a customer and browse the emails sent to them — send date,
              delivery status, and opens.
            </p>
          </div>
          <div className="fade-in hidden text-right text-xs text-[var(--mist)] sm:block">
            {viewer?.verified ? (
              <>
                <div className="text-[var(--fog)]">{viewer.name || "Signed in"}</div>
                {viewer.simulated ? (
                  <div className="mt-1 text-[var(--copper-soft)]">
                    Simulated local viewer
                  </div>
                ) : null}
              </>
            ) : (
              <div>Sign-in required when published</div>
            )}
          </div>
        </header>

        <section className="rise-in-delay mt-12 sm:mt-16">
          <label className="sr-only" htmlFor="customer-search">
            Search customers
          </label>
          <div className="search-shell flex items-center gap-3 rounded-2xl px-4 py-3 sm:px-5 sm:py-4">
            <span className="text-[var(--mist)]" aria-hidden>
              ⌕
            </span>
            <input
              id="customer-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, email, or customer id"
              className="w-full bg-transparent text-base text-[var(--sand)] outline-none placeholder:text-[var(--mist)] sm:text-lg"
              autoComplete="off"
            />
            {isPending ? (
              <span className="text-xs uppercase tracking-[0.18em] text-[var(--mist)]">
                Searching
              </span>
            ) : null}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[var(--mist)]">
            <span
              className={`rounded-full px-2.5 py-1 ${
                source === "databricks"
                  ? "bg-[color-mix(in_srgb,var(--leaf)_35%,transparent)] text-[var(--fog)]"
                  : "bg-[color-mix(in_srgb,var(--copper)_25%,transparent)] text-[var(--copper-soft)]"
              }`}
            >
              {source === "databricks" ? "Live Databricks" : "Sample data"}
            </span>
            {sourceNote ? <span className="max-w-3xl">{sourceNote}</span> : null}
          </div>
        </section>

        {error ? (
          <p className="mt-6 text-sm text-[var(--copper-soft)]">{error}</p>
        ) : null}

        <section className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.35fr)] lg:gap-14">
          <div className="fade-in">
            <h2 className="brand-mark text-2xl text-[var(--sand)]">Customers</h2>
            <p className="mt-1 text-sm text-[var(--mist)]">
              Select someone to open their chronological history.
            </p>
            <ul className="mt-6 space-y-1">
              {customers.map((customer) => {
                const active = selected?.customerId === customer.customerId;
                return (
                  <li key={customer.customerId}>
                    <button
                      type="button"
                      onClick={() => void selectCustomer(customer)}
                      className={`w-full rounded-xl px-3 py-3 text-left transition ${
                        active
                          ? "bg-[color-mix(in_srgb,var(--leaf)_28%,transparent)]"
                          : "hover:bg-[color-mix(in_srgb,var(--fog)_6%,transparent)]"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-medium text-[var(--sand)]">
                          {customer.customerName || customer.customerEmail}
                        </span>
                        <span className="text-xs text-[var(--mist)]">
                          {customer.emailCount} emails
                        </span>
                      </div>
                      <div className="mt-1 truncate text-sm text-[var(--mist)]">
                        {customer.customerEmail}
                      </div>
                      <div className="mt-1 text-xs text-[var(--mist)]">
                        {customer.customerId} · last{" "}
                        {formatDate(customer.lastSendDate)}
                      </div>
                    </button>
                  </li>
                );
              })}
              {customers.length === 0 ? (
                <li className="px-1 py-6 text-sm text-[var(--mist)]">
                  {source === "sample" && deferredQuery.trim()
                    ? "No match in sample data. Fill Databricks App Secrets to query live CIDs."
                    : "No customers match that search."}
                </li>
              ) : null}
            </ul>
          </div>

          <div className="fade-in">
            <h2 className="brand-mark text-2xl text-[var(--sand)]">
              Email history
            </h2>
            <p className="mt-1 text-sm text-[var(--mist)]">
              {selected
                ? `Chronological send log for ${selected.customerName || selected.customerEmail}.`
                : "Pick a customer to load send date, status, and opens."}
            </p>

            {!selected ? (
              <div className="mt-10 border-t border-[var(--line)] pt-8 text-sm text-[var(--mist)]">
                Waiting for a customer selection.
              </div>
            ) : loadingEmails ? (
              <div className="mt-10 text-sm text-[var(--mist)]">
                Loading history…
              </div>
            ) : (
              <ol className="timeline-rail mt-8 space-y-0 pl-1">
                {emails.map((email) => (
                  <li
                    key={email.id}
                    className="relative grid grid-cols-[24px_1fr] gap-4 py-5"
                  >
                    <span
                      className="mt-1.5 h-2.5 w-2.5 rounded-full bg-[var(--leaf-bright)] shadow-[0_0_0_4px_rgba(63,143,112,0.18)]"
                      aria-hidden
                    />
                    <div>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-base font-medium text-[var(--sand)] sm:text-lg">
                          {email.subject}
                        </h3>
                        <time
                          className="text-xs uppercase tracking-[0.14em] text-[var(--mist)]"
                          dateTime={email.sendDate}
                        >
                          {formatDate(email.sendDate)}
                        </time>
                      </div>
                      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                        <div>
                          <dt className="text-xs uppercase tracking-[0.16em] text-[var(--mist)]">
                            Status
                          </dt>
                          <dd
                            className={`mt-1 capitalize ${statusClass(email.status)}`}
                          >
                            {email.status}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-[0.16em] text-[var(--mist)]">
                            Opened
                          </dt>
                          <dd className="mt-1 text-[var(--fog)]">
                            {email.opened ? "Yes" : "No"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-[0.16em] text-[var(--mist)]">
                            Opened at
                          </dt>
                          <dd className="mt-1 text-[var(--fog)]">
                            {formatDate(email.openedAt)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </li>
                ))}
                {emails.length === 0 ? (
                  <li className="py-8 text-sm text-[var(--mist)]">
                    No emails found for this customer.
                  </li>
                ) : null}
              </ol>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
