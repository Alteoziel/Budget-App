import type { Change, Cushion, Pace, RegularPayment } from "@/lib/insights/habits";
import { formatBudgetDate } from "@/lib/money";

/** Small cards that each answer one question. None shows without an answer. */

export const wholeDollars = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

const card = "card-surface rounded-2xl px-4 py-3";
const heading = "text-base font-semibold text-ink-900";

export function PaceLine({ pace }: { pace: Pace }) {
  const diff = pace.spentCents - pace.usualByNowCents;
  const same = Math.abs(diff) < Math.max(1_000, pace.usualByNowCents * 0.03);
  return (
    <p className="mt-0.5 text-sm text-ink-600">
      {same ? (
        "About what you’ve usually spent by now"
      ) : (
        <>
          <span className={`font-semibold ${diff > 0 ? "text-coral-600" : "text-moss-600"}`}>
            {wholeDollars(Math.abs(diff))} {diff > 0 ? "more" : "less"}
          </span>{" "}
          than usual by this day
        </>
      )}
      . Heading for about {wholeDollars(pace.expectedCents)} this month.
    </p>
  );
}

export function ChangesCard({
  changes,
  soFar,
  onOpen,
}: {
  changes: Change[];
  soFar: boolean;
  onOpen: (change: Change) => void;
}) {
  if (changes.length === 0) return null;
  return (
    <section className={card}>
      <h2 className={heading}>What changed</h2>
      <p className="text-[13px] text-ink-600">
        {soFar ? "Compared with this point in a usual month" : "Compared with your usual month"}
      </p>
      <ul className="mt-1">
        {changes.map((change) => (
          <li key={change.category}>
            <button
              type="button"
              onClick={() => onOpen(change)}
              className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left text-sm"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold text-ink-900">{change.name}</span>
                <span className="block text-[13px] text-ink-600">
                  {wholeDollars(change.cents)}, usually {wholeDollars(change.usualCents)}
                </span>
              </span>
              <span
                className={`shrink-0 font-semibold ${change.diffCents > 0 ? "text-coral-600" : "text-moss-600"}`}
              >
                {wholeDollars(Math.abs(change.diffCents))} {change.diffCents > 0 ? "more" : "less"}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const amount = (item: RegularPayment) => `${item.varies ? "about " : ""}${wholeDollars(item.cents)}`;

export function RegularCard({
  payments,
  soon,
  monthlyCents,
  today,
  onOpen,
  onOpenAll,
}: {
  payments: RegularPayment[];
  soon: RegularPayment[];
  monthlyCents: number;
  today: string;
  onOpen: (payment: RegularPayment) => void;
  onOpenAll: () => void;
}) {
  if (payments.length === 0) return null;
  const raised = payments.filter((item) => item.upCents > 0 && !soon.includes(item));
  return (
    <section className={card}>
      <h2 className={heading}>Regular payments</h2>
      <p className="text-[13px] text-ink-600">
        About {wholeDollars(monthlyCents)} a month in payments that repeat
      </p>
      {soon.length + raised.length > 0 ? (
        <ul className="mt-1">
          {[...soon, ...raised].map((item) => (
            <PaymentRow key={item.key} item={item} today={today} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="py-2 text-sm text-ink-600">Nothing due in the next two weeks.</p>
      )}
      {soon.length + raised.length < payments.length ? (
        <button type="button" onClick={onOpenAll} className="min-h-11 text-sm font-semibold text-moss-600">
          Show all {payments.length}
        </button>
      ) : null}
    </section>
  );
}

export function PaymentRow({
  item,
  today,
  onOpen,
}: {
  item: RegularPayment;
  today: string;
  onOpen: (payment: RegularPayment) => void;
}) {
  const due =
    item.nextOn < today
      ? `Expected ${formatBudgetDate(item.nextOn)}`
      : item.nextOn === today
        ? "Due today"
        : `Due around ${formatBudgetDate(item.nextOn)}`;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left text-sm"
      >
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink-900">{item.name}</span>
          <span className="block text-[13px] text-ink-600">
            {due}
            {item.every === "month" ? "" : `, every ${item.every}`}
          </span>
          {item.upCents > 0 ? (
            <span className="block text-[13px] font-semibold text-coral-600">
              Went up {(item.upCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-ink-900">{amount(item)}</span>
      </button>
    </li>
  );
}

export function CushionCard({ cushion }: { cushion: Cushion }) {
  const { months, keptCents, cashCents, leftOut } = cushion;
  const length =
    months < 1
      ? `about ${Math.max(1, Math.round(months * 30))} days`
      : months >= 24
        ? "more than two years"
        : `about ${months < 10 ? Number(months.toFixed(1)) : Math.round(months)} months`;
  return (
    <section className={card}>
      <h2 className={heading}>Your cushion</h2>
      <p className="mt-1 text-sm text-ink-700">
        The {wholeDollars(cashCents)} in your accounts would cover{" "}
        <span className="font-semibold text-ink-900">{length.replace("about 1 months", "about a month")}</span> of
        your usual spending.
      </p>
      <p className="mt-1 text-sm text-ink-700">
        {Math.abs(keptCents) < 2_500 ? (
          "Lately you spend about as much as comes in."
        ) : keptCents > 0 ? (
          <>
            In a usual month you keep about{" "}
            <span className="font-semibold text-moss-600">{wholeDollars(keptCents)}</span>.
          </>
        ) : (
          <>
            In a usual month you spend about{" "}
            <span className="font-semibold text-coral-600">{wholeDollars(-keptCents)} more</span> than comes in.
          </>
        )}
      </p>
      {leftOut.length > 0 ? (
        <p className="mt-1 text-[13px] text-ink-600">
          Retirement isn’t counted: {new Intl.ListFormat("en-US").format(leftOut)}.
        </p>
      ) : null}
    </section>
  );
}
