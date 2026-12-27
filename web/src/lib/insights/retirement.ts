/** Plainly retirement, whatever kind of account the bank calls it. */
const ALWAYS =
  /\b(retirement|40[13] ?[abk]|457 ?b?|(roth|sep|simple|rollover|traditional|inherited) iras?|thrift savings|tsp|pension|annuity|keogh|deferred comp(ensation)?)\b/;
/** Ira and Roth are people's names too, so an everyday account needs more than that. */
const EVERYDAY = /^roth\b|\biras?( (cd|certificate|savings|share|money market|account|plan|\d+)\b|$)/;
/** Enough when the bank also says it isn't a checking or savings account. */
const INVESTMENT =
  /\b(iras?(?!['’]s| &)|roth|sep|simple|rollover|contributory|profit sharing|employer plan)\b|^traditional\b(?!.*\bbrokerage\b)/;

/** “RothIRA”, “401(k)” and “PERSONAL_RETIREMENT” as plain words. */
const plainWords = (name: string) =>
  name
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{L})(\d)/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}&'’]+/gu, " ")
    .trim()
    .toLowerCase();

/**
 * Whether an account is retirement money, which isn't there to live on. The app
 * doesn't store that, so this goes by the name. A card is always debt.
 */
export function isRetirementAccount(account: { name: string; account_type: string }): boolean {
  if (account.account_type === "credit") return false;
  const name = plainWords(account.name);
  return ALWAYS.test(name) || (account.account_type === "other" ? INVESTMENT : EVERYDAY).test(name);
}
