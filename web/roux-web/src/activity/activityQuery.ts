import type { QueryKey } from "@tanstack/react-query";
import { getJson } from "../api/client";
import type { QueryParams } from "../api/url";
import { pageQuery, type PageDto, type PageQuery } from "../paging/paging";
import type { Activity } from "./Activity";

/**
 * A page query of activity as `ActivityList` takes it: `url` is the endpoint answering a page of
 * it, with `params` beside the page's. An app's is a cqrs query: a record's history
 * (`activityQuery(key, "queries/planHistory", { id })`, Go's `activity.History`) or a feed
 * (`"queries/activityFeed"`, Go's `activity.Feed`). `key` is its query key: put a history's key
 * under the record's own (`[...queryKeys.plans.detail(id), "activities"]`) so what refreshes the
 * record refreshes its history.
 */
export function activityQuery(key: QueryKey, url: string, params: QueryParams = {}): PageQuery<Activity> {
  return pageQuery(key, ({ pageIndex = 0 }, signal) =>
    getJson<PageDto<Activity>>(url, { params: { ...params, pageIndex }, signal }),
  );
}
