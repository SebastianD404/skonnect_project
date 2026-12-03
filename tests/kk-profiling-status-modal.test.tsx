// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import KkProfilingStatusModal from "@/app/components/KkProfilingStatusModal";

describe("KK Profiling status modal", () => {
  it("shows the review status, submission date, and monitor action", () => {
    const onMonitorStatus = vi.fn();
    render(
      <KkProfilingStatusModal
        open
        stage="in_progress"
        status="UNDER_REVIEW"
        submittedAt="2026-11-20T00:00:00.000Z"
        reviewNotes={null}
        onClose={vi.fn()}
        onMonitorStatus={onMonitorStatus}
        onReviewAndEdit={vi.fn()}
        onApplyForSkeap={vi.fn()}
      />,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Under Admin Review")).toBeTruthy();
    expect(screen.getByText(/Submitted on/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Monitor Application Status →" }));
    expect(onMonitorStatus).toHaveBeenCalledOnce();
  });

  it("offers edit and status actions for a returned application and closes on Escape", () => {
    const onClose = vi.fn();
    const onReviewAndEdit = vi.fn();
    const onMonitorStatus = vi.fn();
    render(
      <KkProfilingStatusModal
        open
        stage="returned"
        status="NEEDS_REVISION"
        submittedAt={null}
        reviewNotes="Please correct your address."
        onClose={onClose}
        onMonitorStatus={onMonitorStatus}
        onReviewAndEdit={onReviewAndEdit}
        onApplyForSkeap={vi.fn()}
      />,
    );

    expect(screen.getByText("Action Required: Edits Requested")).toBeTruthy();
    expect(screen.getByText("Please correct your address.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review & Update Application" }));
    fireEvent.click(screen.getByRole("button", { name: "Monitor Status" }));
    expect(onReviewAndEdit).toHaveBeenCalledOnce();
    expect(onMonitorStatus).toHaveBeenCalledOnce();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("labels pre-qualified applications for physical verification", () => {
    render(
      <KkProfilingStatusModal
        open
        stage="in_progress"
        status="PRE_QUALIFIED"
        submittedAt={null}
        reviewNotes={null}
        onClose={vi.fn()}
        onMonitorStatus={vi.fn()}
        onReviewAndEdit={vi.fn()}
        onApplyForSkeap={vi.fn()}
      />,
    );

    expect(screen.getByText("For Physical Verification")).toBeTruthy();
  });

  it("offers official status and SKEAP actions for an approved application", () => {
    const onMonitorStatus = vi.fn();
    const onApplyForSkeap = vi.fn();
    render(
      <KkProfilingStatusModal
        open
        stage="approved"
        status="APPROVED"
        submittedAt="2026-11-20T00:00:00.000Z"
        reviewNotes={null}
        onClose={vi.fn()}
        onMonitorStatus={onMonitorStatus}
        onReviewAndEdit={vi.fn()}
        onApplyForSkeap={onApplyForSkeap}
      />,
    );

    expect(screen.getByText("KK Profiling Application Approved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View Official Status" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply for SKEAP Scholarship" }));
    expect(onMonitorStatus).toHaveBeenCalledOnce();
    expect(onApplyForSkeap).toHaveBeenCalledOnce();
  });
});
