"use client";

import { useState, useTransition } from "react";
import { useActions } from "@/components/ActionsProvider";
import type { ImportActionResult } from "@/lib/actions";

export function ImportForm() {
  const { importYnabCsvAction } = useActions();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ImportActionResult | null>(null);

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Lets the same file be chosen again after a problem.
    event.target.value = "";
    if (!file) return;

    startTransition(async () => {
      try {
        const text = await file.text();
        const next = await importYnabCsvAction({
          csvText: text,
          filename: file.name,
        });
        setResult(next);
      } catch (error) {
        setResult({
          ok: false,
          inserted: 0,
          skipped: 0,
          errors: [error instanceof Error ? error.message : "Upload failed"],
          message: "Could not read or import that file.",
        });
      }
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-600">
        In YNAB, open Reflect, then Income vs Expense, and export it. A register export works too. Importing the
        same thing twice is safe.
      </p>
      <label
        className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-ink-900/15 bg-white px-4 text-sm font-semibold text-ink-800 focus-within:ring-2 focus-within:ring-moss-400 ${
          pending ? "opacity-60" : ""
        }`}
      >
        {pending ? "Importing…" : "Choose a file"}
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          disabled={pending}
          onChange={onFileChange}
        />
      </label>

      {result ? (
        <div
          className={`rounded-lg px-3 py-3 ${
            result.ok ? "bg-moss-500/10" : "bg-coral-400/15"
          }`}
        >
          <p className="font-semibold text-ink-900">{result.message}</p>
          <p className="mt-2 text-sm text-ink-700">
            {result.inserted} added · {result.skipped} skipped
          </p>
          {result.errors.length > 0 ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-ink-600">
              {result.errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
