// The page a request comes from, as its route pattern (/customers/$customerId), never its URL: the
// URL carries ids and searches. Sent with every request as the W3C baggage member roux.page, which
// the server records beside each query and command (roux.page), so usage can be read by page.

let current: () => string | undefined = () => undefined;

/** Where the API client reads the current page from: AppShell sets it to its router's last match. */
export function pageFrom(source: () => string | undefined): void {
  current = source;
}

/** The baggage header naming the current page, or none when no router has said. */
export function pageHeaders(): Record<string, string> {
  const page = current();
  return page === undefined ? {} : { baggage: `roux.page=${encodeURIComponent(page)}` };
}
