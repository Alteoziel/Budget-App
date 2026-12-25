// Deterministic fake household: 3 years of history, two linked banks. No real data.
const PAYEES = [
  ["Harvest Market", "Groceries", 18, 140], ["Corner Bakery", "Eating out", 6, 28],
  ["Taco Stand", "Eating out", 9, 32], ["Fuel Stop", "Gas", 25, 58],
  ["City Power", "Utilities", 70, 130], ["Fiberline Internet", "Utilities", 60, 60],
  ["Campus Books", "School", 15, 120], ["Movie House", "Fun", 12, 40],
  ["Trail Outfitters", "Fun", 20, 90], ["Pharmacy Plus", "Health", 8, 45],
  ["Garage Works", "Car repairs", 40, 260], ["Air Fund Transfer", "Travel", 50, 200],
];
export const GROUPS = {
  Bills: ["Rent", "Utilities", "Phone", "Insurance"],
  Everyday: ["Groceries", "Eating out", "Gas", "Health"],
  Goals: ["Travel", "Emergency fund", "School"],
  Extras: ["Fun", "Gifts", "Car repairs"],
};

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}
const iso = (d) => d.toISOString().slice(0, 10);
const uuid = (kind, n) => `${kind.toString(16).padStart(8, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const q = (v) => (v == null ? "null" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`);

export function buildHousehold({ transactionsPerBank = 1200, newPerBank = 6 } = {}) {
  const rand = rng(42);
  const user = { id: uuid(1, 1), email: "sam@example.test" };
  const budgetId = uuid(2, 1);
  const banks = [
    { name: "Canyon Credit Union", token: "access-lab-1", accounts: [["Everyday Checking", "checking", "4821"], ["Rainy Day Savings", "savings", "7710"]] },
    { name: "Summit Card", token: "access-lab-2", accounts: [["Summit Rewards Card", "credit", "0093"]] },
  ];
  const categories = Object.entries(GROUPS).flatMap(([group, names], g) =>
    names.map((name, i) => ({ id: uuid(4, g * 10 + i + 1), groupId: uuid(3, g + 1), group, name, sort: i })));
  const categoryId = new Map(categories.map((c) => [c.name, c.id]));
  const plaidItems = {};
  const stored = [];
  banks.forEach((bank, b) => {
    const total = transactionsPerBank + newPerBank;
    const transactions = Array.from({ length: total }, (_, i) => {
      const daysAgo = Math.floor(((total - 1 - i) / total) * 1000);
      const [payee, category, low, high] = PAYEES[Math.floor(rand() * PAYEES.length)];
      const paycheck = b === 0 && i % 11 === 0;
      const amount = paycheck ? -(1450 + Math.floor(rand() * 300)) : Math.round((low + rand() * (high - low)) * 100) / 100;
      return {
        transaction_id: `lab-${b}-${String(i).padStart(5, "0")}-abcdefghijklmnopqrstuvwxy`,
        account_id: `plaid-acct-${b}-0`, amount, pending: false, pending_transaction_id: null,
        date: iso(new Date(Date.now() - daysAgo * 86_400_000)),
        name: paycheck ? "Payroll Deposit" : payee, merchant_name: paycheck ? "Payroll Deposit" : payee,
        _category: paycheck ? null : category,
      };
    });
    plaidItems[bank.token] = {
      transactions,
      accounts: bank.accounts.map(([name, subtype, mask], a) => ({
        account_id: `plaid-acct-${b}-${a}`, name, official_name: name, mask, subtype,
        type: subtype === "credit" ? "credit" : "depository", balances: { iso_currency_code: "USD" } })),
    };
    stored.push(...transactions.slice(0, transactionsPerBank).map((t, i) => ({
      id: uuid(6 + b, i + 1), account: uuid(5, b * 10 + 1), t,
      category: t._category && i > transactionsPerBank - 6 && i % 2 ? null : t._category ? categoryId.get(t._category) : null })));
  });
  return { user, budgetId, banks, categories, plaidItems, stored, transactionsPerBank };
}

export function householdSql(h, encryptSecret) {
  const month = iso(new Date()).slice(0, 7);
  const out = ["begin;", "set local session_replication_role = replica;"];
  const insert = (table, columns, rows) => {
    for (let i = 0; i < rows.length; i += 500) {
      out.push(`insert into public.${table} (${columns}) values ${rows.slice(i, i + 500).map((r) => `(${r.map(q).join(",")})`).join(",")};`);
    }
  };
  out.push(`insert into auth.users (id,email) values (${q(h.user.id)},${q(h.user.email)});`);
  insert("budgets", "id,name,created_by", [[h.budgetId, "Household", h.user.id]]);
  insert("profiles", "id,display_name,current_budget_id", [[h.user.id, "Sam", h.budgetId]]);
  insert("budget_members", "budget_id,user_id,role", [[h.budgetId, h.user.id, "owner"]]);
  insert("category_groups", "id,user_id,budget_id,name,sort_order", Object.keys(GROUPS).map((name, i) => [uuid(3, i + 1), h.user.id, h.budgetId, name, i]));
  insert("categories", "id,user_id,budget_id,group_id,name,sort_order,assign_percent,goal_cents",
    h.categories.map((c, i) => [c.id, h.user.id, h.budgetId, c.groupId, c.name, c.sort, i % 3 === 0 ? 10 : 0, i % 4 === 0 ? 20000 + i * 1000 : null]));
  h.banks.forEach((bank, b) => {
    insert("accounts", "id,user_id,budget_id,name,account_type,sort_order", bank.accounts.map(([name, type], a) => [uuid(5, b * 10 + a + 1), h.user.id, h.budgetId, name, type, b * 10 + a]));
    insert("plaid_items", "id,budget_id,item_id,institution_name,access_token_encrypted,created_by,sync_cursor", [[uuid(8, b + 1), h.budgetId, `item-${b}`, bank.name, encryptSecret(bank.token), h.user.id, String(h.transactionsPerBank)]]);
    insert("plaid_accounts", "budget_id,plaid_item_id,plaid_account_id,account_id", bank.accounts.map((_, a) => [h.budgetId, uuid(8, b + 1), `plaid-acct-${b}-${a}`, uuid(5, b * 10 + a + 1)]));
  });
  insert("transactions", "id,user_id,budget_id,account_id,category_id,occurred_on,payee,amount_cents,cleared,external_id",
    h.stored.map(({ id, account, t, category }) => [id, h.user.id, h.budgetId, account, category, t.date, t.name, -Math.round(t.amount * 100), "true", `plaid:${t.transaction_id}`]));
  // Fund every category enough to cover its history, with one left overspent.
  const spent = new Map();
  for (const s of h.stored) if (s.category) spent.set(s.category, (spent.get(s.category) ?? 0) + Math.round(s.t.amount * 100));
  insert("category_months", "user_id,budget_id,category_id,month,assigned_cents",
    h.categories.map((c, i) => [h.user.id, h.budgetId, c.id, month, (spent.get(c.id) ?? 0) + (c.name === "Eating out" ? -2350 : 4000 + i * 1500)]));
  out.push("commit;");
  return out.join("\n");
}
