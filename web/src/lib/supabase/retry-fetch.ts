/** How long to wait before each new try. The clocks differ by a second or so. */
const WAITS_MS = [300, 700, 1500];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Supabase sometimes turns away a sign-in token it made a moment earlier,
 * saying it was "issued at future", because its servers' clocks differ
 * slightly. https://supabase.com/kb/troubleshooting/postgrest-error-pgrst303-jwt-issued-at-future-dc3630
 */
async function isTokenTooNew(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  try {
    const body = (await response.clone().json()) as { code?: string; message?: string };
    // Older versions say it as PGRST301 "JWTIssuedAtFuture".
    return /^PGRST30\d$/.test(body.code ?? "") && /issued ?at ?future/i.test(body.message ?? "");
  } catch {
    return false;
  }
}

/**
 * fetch for Supabase clients that waits out that error. The token is checked
 * before anything runs, so repeating the request can't save something twice.
 * Every other answer, including any other 401, is passed on at once.
 */
export const retryFetch: typeof fetch = async (input, init) => {
  let response = await fetch(input, init);
  // A stream can only be sent once.
  if (input instanceof Request || init?.body instanceof ReadableStream) return response;
  for (const wait of WAITS_MS) {
    if (!(await isTokenTooNew(response))) break;
    await sleep(wait);
    // While a page renders, Next.js answers a repeated read from memory, which
    // would be the same refusal again. A request with a signal is always sent.
    response = await fetch(input, { ...init, signal: init?.signal ?? new AbortController().signal });
  }
  return response;
};
