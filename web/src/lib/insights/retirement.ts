/** Names banks give retirement accounts. */
const RETIREMENT =
  /\b(retire(ment|d)?|401\s?\(?[ak]\)?|403\s?\(?b\)?|457\s?\(?b\)?|ira(?!['’]s)|roth|sep[- ]ira|tsp|thrift savings|pension|annuity|keogh)(?![a-z0-9])/i;
/** Too ordinary to go by, unless the bank also says it is an investment. */
const RETIREMENT_IF_OTHER = /\b(traditional|rollover|employer plan)\b/i;

/**
 * Whether an account is retirement money, which isn't there to live on. The app
 * doesn't store that, so this goes by the name. A card is always debt.
 */
export function isRetirementAccount(account: { name: string; account_type: string }): boolean {
  if (account.account_type === "credit") return false;
  return (
    RETIREMENT.test(account.name) ||
    (account.account_type === "other" && RETIREMENT_IF_OTHER.test(account.name))
  );
}
