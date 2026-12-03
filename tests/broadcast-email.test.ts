import { afterEach, describe, expect, it, vi } from "vitest";
import { sendTransactionalEmail } from "@/lib/broadcast-email";

describe("transactional email delivery defaults", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses a consistent sender and creates plain text from HTML-only messages", async () => {
    vi.stubEnv("GMAIL_USER", "sender@example.com");
    vi.stubEnv("EMAIL_REPLY_TO", "help@example.com");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://skonnect.example/path/");
    const sendMail = vi.fn().mockResolvedValue({ messageId: "message-1" });
    const transporter = { sendMail } as unknown as Parameters<typeof sendTransactionalEmail>[0];

    await sendTransactionalEmail(
      transporter,
      "applicant@example.com",
      "ACTION REQUIRED: PLEASE UPDATE!!!",
      undefined,
      "application-1",
      '<p>Hello &amp; welcome.</p><a href="https://skonnect.example/applications">Review application</a>',
    );

    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: "SKonnect Barangay Pico <sender@example.com>",
      replyTo: "help@example.com",
      subject: "Please Update",
      headers: {
        "X-Entity-Ref-ID": "skonnect-application-1",
        "X-Auto-Response-Suppress": "OOF, AutoReply",
      },
      text: expect.stringContaining("Hello & welcome."),
      html: expect.stringContaining("Review application"),
    }));
    const sentMessage = sendMail.mock.calls[0][0];
    expect(sentMessage.text).toContain("Review application (https://skonnect.example/applications)");
    expect(sentMessage.text).not.toContain("<p>");
  });

  it("uses the sender address as reply-to when no reply address is configured", async () => {
    vi.stubEnv("GMAIL_USER", "sender@example.com");
    vi.stubEnv("EMAIL_REPLY_TO", "");
    vi.stubEnv("APP_URL", "https://skonnect.example/");
    const sendMail = vi.fn().mockResolvedValue({ messageId: "message-2" });
    const transporter = { sendMail } as unknown as Parameters<typeof sendTransactionalEmail>[0];

    await sendTransactionalEmail(
      transporter,
      "applicant@example.com",
      "Application update",
      "Your application was updated.",
      "application-2",
    );

    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      replyTo: "sender@example.com",
      text: expect.stringContaining("Open SKonnect: https://skonnect.example"),
      html: expect.stringContaining("max-width:560px"),
    }));
  });

  it("uses the configured production origin instead of a localhost URL", async () => {
    vi.stubEnv("GMAIL_USER", "sender@example.com");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    vi.stubEnv("APP_URL", "https://production.example/nested/path/");
    const sendMail = vi.fn().mockResolvedValue({ messageId: "message-3" });
    const transporter = { sendMail } as unknown as Parameters<typeof sendTransactionalEmail>[0];

    await sendTransactionalEmail(
      transporter,
      "applicant@example.com",
      "Application update",
      "Your application was updated.",
      "application-3",
    );

    expect(sendMail.mock.calls[0][0].text).toContain(
      "Open SKonnect: https://production.example",
    );
    expect(sendMail.mock.calls[0][0].text).not.toContain("localhost");
  });

  it("uses the supplied CTA URL without appending a raw URL to the text body", async () => {
    vi.stubEnv("GMAIL_USER", "sender@example.com");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://skonnect.example");
    const sendMail = vi.fn().mockResolvedValue({ messageId: "message-4" });
    const transporter = { sendMail } as unknown as Parameters<typeof sendTransactionalEmail>[0];

    await sendTransactionalEmail(
      transporter,
      "scholar@example.com",
      "Upload requirements",
      "Your submission is open on or before November 24, 2026 at 3:59 PM PHT.",
      "requirements-1",
      undefined,
      "https://skonnect.example/grantee-dashboard/documents",
      false,
    );

    const sentMessage = sendMail.mock.calls[0][0];
    expect(sentMessage.html).toContain(
      'href="https://skonnect.example/grantee-dashboard/documents"',
    );
    expect(sentMessage.html).toContain(">Open SKonnect</a>");
    expect(sentMessage.text).toContain("Open SKonnect");
    expect(sentMessage.text).not.toContain("https://");
    expect(sentMessage.text).not.toContain("Open your requirements:");
  });
});
