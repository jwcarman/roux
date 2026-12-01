// Charts from the data model. The picture (barDrawing.tsx) loads lazily; each chart also renders its numbers as a
// table only a screen reader sees, so what the bars say is never only in a picture.
import { lazy, Suspense } from "react";
import { Box, Table, Text, VisuallyHidden } from "@chakra-ui/react";
import { rouxCatalog } from "../../a2ui";
import { formatDate, formatNumber } from "../../dates";
import { formatMoney, type Money } from "../../money";
import { digitsOf, organizationCurrency } from "../../money/money";
import { organization } from "../../organization/organization";
import type { Drawn } from "./barDrawing";
import { defineComponent, useComponentId } from "./layout";

const { BarChart: BarChartApi } = rouxCatalog.apis;

type Row = { [field: string]: unknown };
type Format = "number" | "money";
type XFormat = "text" | "month" | "date";

/** A series' tone as a color token: accent is the organization's palette, the rest are a badge's tones. */
export const SERIES_COLORS = {
  accent: "colorPalette.solid",
  neutral: "gray.solid",
  info: "blue.solid",
  success: "green.solid",
  warning: "orange.solid",
  danger: "red.solid",
} as const;
type SeriesTone = keyof typeof SERIES_COLORS;

/** The tones series take in order when they name none: the app's color first. */
const DEFAULT_TONES: SeriesTone[] = ["accent", "info", "warning", "success", "danger", "neutral"];

/** A series' value is money or a number (the catalog's rule), and null when there is none. */
const isMoney = (value: unknown): value is Money => typeof value === "object" && value !== null;

/**
 * What a bar's height is: an amount in whole units of its currency (`$1,200.50` is 1200.5), so the axis picks round
 * amounts ($1K, not 95,000 cents); a number as it is.
 */
function heightOf(value: unknown): number {
  if (isMoney(value)) return value.minorUnits / 10 ** digitsOf(value.currency);
  return typeof value === "number" ? value : 0;
}

/** A first-of-month date as its month and year (`Nov 2026`), in the organization's locale. */
function formatMonth(iso: string): string {
  const [year, month] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat(organization().locale, { month: "short", year: "numeric" }).format(
    new Date(year, month - 1, 1),
  );
}

/** A row's label, as xFormat says. */
export function labelOf(value: unknown, xFormat: XFormat | undefined): string {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return "";
  if (xFormat === "month") return formatMonth(value);
  return xFormat === "date" ? formatDate(value) : value;
}

/**
 * A row's label under its bar: a date as its month and day (`Nov 29`), short enough for every bar to have one; the
 * year is in the table and the tooltip's heading does not need it. Anything else as labelOf writes it.
 */
export function axisLabelOf(value: unknown, xFormat: XFormat | undefined): string {
  if (xFormat !== "date" || typeof value !== "string") return labelOf(value, xFormat);
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat(organization().locale, { month: "short", day: "numeric" }).format(
    new Date(year, month - 1, day),
  );
}

/** The currency the rows' amounts are in: the first amount's, or the organization's when there is none. */
function currencyOf(rows: Row[], fields: string[]): string {
  for (const row of rows) {
    for (const field of fields) {
      const value = row[field];
      if (isMoney(value)) return value.currency;
    }
  }
  return organizationCurrency().currency;
}

/** A bar's height written out: an amount exactly, as a money cell writes it; a count as a number cell does. */
function valueText(height: number, format: Format, currency: string): string {
  // Back to minor units, rounded off any floating point the division left, so the amount is written exactly.
  const minorUnits = Math.round(height * 10 ** digitsOf(currency));
  return format === "money" ? formatMoney({ minorUnits, currency }) : formatNumber(height);
}

/** An axis tick: short (`$1.25K`), since the axis only orients the eye; the tooltip and table say the exact value. */
function tickText(height: number, format: Format, currency: string): string {
  const { locale } = organization();
  return format === "money"
    ? new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        notation: "compact",
        maximumSignificantDigits: 3,
      }).format(height)
    : new Intl.NumberFormat(locale, { notation: "compact", maximumSignificantDigits: 3 }).format(height);
}

/** Round steps: 1, 2, 2.5 or 5 of a power of ten. */
const ROUND_STEPS = [1, 2, 2.5, 5, 10];

/**
 * The value axis's ticks: from zero up to the first round step at or above `top`, about five of them, so the tallest
 * bar nearly fills the chart and each line falls on an amount read at a glance (2,150 gives 0 to 2,500 by 500).
 */
export function ticksFor(top: number): number[] {
  if (top <= 0) return [0, 1];
  const rough = top / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * (ROUND_STEPS.find((round) => round * power >= rough) as number);
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step);
}

/** The picture, loaded on first use: Recharts stays out of a page that shows no chart. */
const BarDrawing = lazy(() => import("./barDrawing"));

const BarChart = defineComponent(BarChartApi, ({ props }) => {
  const id = useComponentId();
  const rows = (props.rows ?? []) as Row[];
  if (rows.length === 0) {
    return (
      <Text data-component-id={id} color="fg.muted">
        {props.emptyText ?? "Nothing yet"}
      </Text>
    );
  }
  const series = props.series.map((item, i) => ({
    name: item.field,
    label: item.label,
    color: SERIES_COLORS[item.tone ?? DEFAULT_TONES[i % DEFAULT_TONES.length]],
  }));
  const fields = series.map((item) => item.name);
  const currency = currencyOf(rows, fields);
  const data: Drawn[] = rows.map((row) => ({
    label: axisLabelOf(row[props.x], props.xFormat),
    ...Object.fromEntries(fields.map((field) => [field, heightOf(row[field])])),
  }));
  const stacked = props.stacked === true;
  // The tallest bar: a stacked row's series summed, otherwise its largest.
  const top = Math.max(
    0,
    ...data.map((row) => {
      const heights = fields.map((field) => row[field] as number);
      return stacked ? heights.reduce((sum, height) => sum + height, 0) : Math.max(...heights);
    }),
  );
  return (
    <Box data-component-id={id}>
      {/* While Recharts loads, the space the chart will take, so nothing below it jumps. */}
      <Suspense fallback={<Box aspectRatio="landscape" maxH="xs" />}>
        <BarDrawing
          data={data}
          series={series}
          ticks={ticksFor(top)}
          // Bars sharing a stackId pile up; the chart's own id is one no other chart shares.
          stack={stacked ? id : undefined}
          tickText={(height) => tickText(height, props.format, currency)}
          valueText={(height) => valueText(height, props.format, currency)}
        />
      </Suspense>
      <VisuallyHidden>
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeader />
              {series.map((item) => (
                <Table.ColumnHeader key={item.name}>{item.label}</Table.ColumnHeader>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {data.map((row, i) => (
              <Table.Row key={row.label}>
                <Table.Cell as="th" scope="row">
                  {labelOf(rows[i][props.x], props.xFormat)}
                </Table.Cell>
                {fields.map((field) => (
                  <Table.Cell key={field}>{valueText(row[field] as number, props.format, currency)}</Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      </VisuallyHidden>
    </Box>
  );
});

export const chartComponents = [BarChart];
