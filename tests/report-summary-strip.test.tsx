// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import ReportSummaryStrip from "@/components/admin/ReportSummaryStrip";
import type { ReportSummaryMetric } from "@/components/admin/ReportSummaryStrip";

describe("ReportSummaryStrip", () => {
  it.each([
    [2, "lg:grid-cols-2"],
    [3, "lg:grid-cols-3"],
    [4, "lg:grid-cols-4"],
    [5, "lg:grid-cols-4"],
  ])("spans %i metrics with the shared responsive grid", (count, columns) => {
    const metrics: ReportSummaryMetric[] = Array.from({ length: count }, (_, index) => ({
      id: `metric-${index}`,
      label: `Metric ${index + 1}`,
      value: index,
      subtitle: "Summary",
    }));

    render(<ReportSummaryStrip metrics={metrics} />);

    const strip = screen.getByText("Metric 1").closest(".grid");
    expect(strip).toHaveClass("grid-cols-1", "sm:grid-cols-2", columns);
    expect(strip?.querySelectorAll("article")).toHaveLength(count);
    strip?.querySelectorAll("article").forEach((cell) => {
      expect(cell).toHaveClass("p-4", "flex", "flex-col", "justify-between");
    });
  });

  it("clamps single-metric progress to the 0–100 range", () => {
    render(
      <ReportSummaryStrip
        metrics={[
          {
            id: "low",
            label: "Low",
            value: 1,
            subtitle: "Low progress",
            progressPct: -12,
          },
          {
            id: "high",
            label: "High",
            value: 2,
            subtitle: "High progress",
            progressPct: 145,
          },
        ]}
      />,
    );

    expect(screen.getByRole("progressbar", { name: "Low share" })).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByRole("progressbar", { name: "High share" })).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("progressbar", { name: "Low share" }).firstElementChild).toHaveStyle({
      width: "0%",
    });
    expect(screen.getByRole("progressbar", { name: "High share" }).firstElementChild).toHaveStyle({
      width: "100%",
    });
  });
});
