// A BarChart's picture, drawn by Chakra's charts (Recharts) in the theme's colors. chart.tsx loads it lazily, so an
// app pays for Recharts only on a page that shows a chart.
import { Chart, useChart } from "@chakra-ui/charts";
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from "recharts";

/** A row as drawn: its label, then each series' bar height by field. */
export type Drawn = { [field: string]: string | number };

/** One series as drawn: its field, its label and its color token. */
export type DrawnSeries = { name: string; label: string; color: string };

export type BarDrawingProps = {
  data: Drawn[];
  series: DrawnSeries[];
  ticks: number[];
  /** The stackId its bars share when stacked, so they pile up; undefined draws them side by side. */
  stack: string | undefined;
  tickText: (height: number) => string;
  valueText: (height: number) => string;
};

export default function BarDrawing({ data, series, ticks, stack, tickText, valueText }: Readonly<BarDrawingProps>) {
  const chart = useChart({ data, series });
  // useChart types a token's color as any; it is a CSS color (`var(--chakra-colors-green-solid)`).
  const colorOf = (token: string): string => String(chart.color(token));
  return (
    <Chart.Root maxH="xs" chart={chart} aria-hidden data-testid="chart-drawing">
      <BarChart responsive data={chart.data} accessibilityLayer={false}>
        <CartesianGrid stroke={colorOf("border.muted")} vertical={false} />
        {/* Every bar labelled: interval 0 keeps Recharts from dropping labels it thinks crowded. */}
        <XAxis dataKey={chart.key("label")} interval={0} tickLine={false} axisLine={false} />
        <YAxis
          ticks={ticks}
          domain={[0, ticks[ticks.length - 1]]}
          interval={0}
          tickLine={false}
          axisLine={false}
          tickFormatter={tickText}
        />
        <Tooltip
          cursor={{ fill: colorOf("bg.muted") }}
          animationDuration={100}
          content={<Chart.Tooltip formatter={valueText} />}
        />
        {series.length > 1 && <Legend itemSorter={null} content={<Chart.Legend />} />}
        {series.map((item, i) => (
          <Bar
            key={item.name}
            isAnimationActive={false}
            dataKey={chart.key(item.name)}
            fill={colorOf(item.color)}
            stackId={stack}
            radius={stack === undefined || i === series.length - 1 ? [4, 4, 0, 0] : 0}
          />
        ))}
      </BarChart>
    </Chart.Root>
  );
}
