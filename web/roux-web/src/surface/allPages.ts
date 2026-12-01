// A Calendar's range, every page of it: a calendar shows all it holds and has no pager.
import { getJson } from "../api/client";
import { MAX_PAGE_SIZE } from "../paging/paging";
import type { Pagination } from "./values";

/** The most pages a range is fetched in: 1,000 items at 100 a page. Past it the calendar says it shows the first. */
export const CALENDAR_MAX_PAGES = 10;

type Page = { data: unknown[]; pagination: Pagination };

/**
 * Every row of the query `name` over `params`, as one page: its `data` all the rows, its `pagination.hasNext` true only
 * when the cap stopped the fetch with more to come. A page that fails fails the whole range.
 */
export async function fetchRange(name: string, params: Record<string, unknown>, signal: AbortSignal): Promise<Page> {
  const data: unknown[] = [];
  const page = await fetchPagesFrom(name, params, signal, 0, data);
  return { data, pagination: { ...page.pagination, pageIndex: 0, pageSize: data.length } };
}

/** Each page from pageIndex on is fetched after the one before it, since only that one says whether another follows. */
async function fetchPagesFrom(
  name: string,
  params: Record<string, unknown>,
  signal: AbortSignal,
  pageIndex: number,
  data: unknown[],
): Promise<Page> {
  const page = await getJson<Page>(`queries/${name}`, {
    params: { ...params, pageIndex, pageSize: MAX_PAGE_SIZE },
    signal,
  });
  data.push(...page.data);
  const next = pageIndex + 1;
  return page.pagination.hasNext && next < CALENDAR_MAX_PAGES ? fetchPagesFrom(name, params, signal, next, data) : page;
}
