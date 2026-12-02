// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AdminApplicationDocumentsModal from "@/components/admin/AdminApplicationDocumentsModal";
import type { AdminApplicationDocumentsRecord } from "@/lib/admin-application-documents";

const waitlistedApplication: AdminApplicationDocumentsRecord = {
  id: "skeap-application-123",
  applicantName: "Sample Applicant",
  applicantEmail: "applicant@example.com",
  submittedAt: "2026-12-02T00:00:00.000Z",
  status: "WAITLISTED",
  noticeStatus: "Waiting in Queue",
  documents: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Admin application document viewer", () => {
  it("uses the active application PDF endpoint and shows failures as a toast", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "Application not found" }),
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    render(
      <AdminApplicationDocumentsModal
        isOpen
        application={waitlistedApplication}
        onClose={vi.fn()}
        onPromote={vi.fn()}
      />,
    );

    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByText("Preview SKEAP Application Form")).not.toBeInTheDocument();
    const downloadButton = screen.getByRole("button", { name: "Download Application (PDF)" });
    expect(downloadButton.closest("header")).not.toBeNull();

    fireEvent.click(downloadButton);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/applications/skeap-application-123/download",
        { cache: "no-store" },
      );
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Application not found");

    const footer = screen.getByText("Promote to Grantee").closest("footer");
    if (!footer) throw new Error("Expected the modal actions footer.");
    expect(within(footer).getAllByRole("button")).toHaveLength(2);
  });
});
