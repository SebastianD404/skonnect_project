// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSkeapApplicationPdfDownload } from "@/components/useSkeapApplicationPdfDownload";

let originalCreateObjectURL: PropertyDescriptor | undefined;
let originalRevokeObjectURL: PropertyDescriptor | undefined;

describe("SKEAP application PDF download", () => {
  afterEach(() => {
    if (originalCreateObjectURL) {
      Object.defineProperty(URL, "createObjectURL", originalCreateObjectURL);
    } else {
      Reflect.deleteProperty(URL, "createObjectURL");
    }
    if (originalRevokeObjectURL) {
      Object.defineProperty(URL, "revokeObjectURL", originalRevokeObjectURL);
    } else {
      Reflect.deleteProperty(URL, "revokeObjectURL");
    }
    originalCreateObjectURL = undefined;
    originalRevokeObjectURL = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("downloads a JSON-transported PDF as an in-memory Blob", async () => {
    vi.useFakeTimers();
    const pdfBase64 = btoa("%PDF-1.7\n");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          filename: "SKEAP-Application-Last-First.pdf",
          pdfBase64,
        }),
      })
    );
    const createObjectURL = vi.fn(() => "blob:application-pdf");
    const revokeObjectURL = vi.fn();
    originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const createdLink: { current: HTMLAnchorElement | null } = { current: null };
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const element = createElement(tagName, options);
      if (element instanceof HTMLAnchorElement) createdLink.current = element;
      return element;
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const { result } = renderHook(() => useSkeapApplicationPdfDownload("/api/applications/1/download"));
    await act(async () => {
      await result.current.download();
    });

    expect(createObjectURL).toHaveBeenCalledWith(
      expect.objectContaining({ type: "application/pdf" })
    );
    expect(createdLink.current?.href).toBe("blob:application-pdf");
    expect(createdLink.current?.download).toBe("SKEAP-Application-Last-First.pdf");
    expect(result.current.downloadError).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:application-pdf");
  });

  it("downloads a binary PDF response using its content-disposition filename", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: {
          get: (name: string) => name.toLowerCase() === "content-type"
            ? "application/pdf"
            : 'attachment; filename="SKEAP-Application-Last-First.pdf"',
        },
        blob: vi.fn().mockResolvedValue(new Blob(["%PDF-1.7\n"])),
      })
    );
    const createObjectURL = vi.fn(() => "blob:application-pdf");
    originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    const createdLink: { current: HTMLAnchorElement | null } = { current: null };
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const element = createElement(tagName, options);
      if (element instanceof HTMLAnchorElement) createdLink.current = element;
      return element;
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const { result } = renderHook(() => useSkeapApplicationPdfDownload("/api/admin/skeap-applications/1/download"));
    await act(async () => {
      await result.current.download();
    });

    expect(createdLink.current?.download).toBe("SKEAP-Application-Last-First.pdf");
    expect(result.current.downloadError).toBeNull();
  });

  it("shows the server's JSON error message without attempting a download", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: vi.fn().mockResolvedValue({ error: "Unauthorized" }),
      })
    );
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const { result } = renderHook(() => useSkeapApplicationPdfDownload("/api/applications/1/download"));
    await act(async () => {
      await result.current.download();
    });

    expect(result.current.downloadError).toBe("Unauthorized");
    expect(result.current.isDownloadingPdf).toBe(false);
    expect(consoleWarn).toHaveBeenCalledWith("SKEAP application PDF request was rejected.");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("replaces technical server errors with a safe message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: vi.fn().mockResolvedValue({
          error: "ENOENT: no such file or directory, open 'C:\\Users\\New User\\public\\SKEAP Application Form.pdf'",
        }),
      })
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const { result } = renderHook(() => useSkeapApplicationPdfDownload("/api/admin/skeap-applications/1/download"));
    await act(async () => {
      await result.current.download();
    });

    expect(result.current.downloadError).toBe("Failed to generate SKEAP Application PDF. Please try again.");
  });
});
