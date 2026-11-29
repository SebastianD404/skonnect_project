import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { NextRequest } from "next/server";

// Mock prisma
const mockFindUnique = vi.fn();
const mockUpdateMany = vi.fn();
const mockFindUniqueOrThrow = vi.fn();
const mockAuditCreate = vi.fn();
const mockSendReviewEmail = vi.fn();
const mockNotifyPhysicalCtc = vi.fn();
const mockWriteSubmissionNotification = vi.fn();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    submission: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
    },
    auditLog: { create: (...args: unknown[]) => mockAuditCreate(...args) },
    notification: { create: vi.fn() },
    $transaction: async (cb: (tx: unknown) => unknown) => {
      // Execute the callback with a transaction-like object that forwards updates to our mocks
      return cb({
        submission: {
          findUnique: async () => ({ grantee: { status: "ACTIVE" } }),
          updateMany: (...args: unknown[]) => mockUpdateMany(...args),
          findUniqueOrThrow: (...args: unknown[]) => mockFindUniqueOrThrow(...args),
        },
        auditLog: { create: (...args: unknown[]) => mockAuditCreate(...args) },
        notification: { create: vi.fn() },
      });
    },
  },
}));

vi.mock('@/lib/grantee-submission-notifications', () => ({
  notifyGranteePhysicalCtcStatus: (...args: unknown[]) => mockNotifyPhysicalCtc(...args),
  sendGranteeSubmissionReviewEmail: (...args: unknown[]) => mockSendReviewEmail(...args),
  writeGranteeSubmissionNotification: (...args: unknown[]) => mockWriteSubmissionNotification(...args),
}));
vi.mock('@/lib/active-grantees-mv', () => ({ refreshActiveGranteesMV: vi.fn() }));
vi.mock('@/lib/skeap-compliance-probation', () => ({
  syncSkeapComplianceProbation: vi.fn(),
}));

// Mock supabase client
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'admin-user', email: 'admin@example.com' } } }),
    },
  }),
}));

// Mock ensureProfile
vi.mock('@/lib/auth', () => ({
  ensureProfile: async () => ({ id: 'admin-id', role: 'SK_OFFICIAL' }),
}));

// Import the POST handler after mocks
import { POST } from '../app/api/admin/submissions/[id]/review/route';

function createRequest(body: Record<string, unknown>): NextRequest {
  return {
    headers: { get: () => "application/json" },
    json: async () => body,
  } as unknown as NextRequest;
}

function createContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  mockFindUnique.mockReset();
  mockUpdateMany.mockReset();
  mockFindUniqueOrThrow.mockReset();
  mockAuditCreate.mockReset();
  mockSendReviewEmail.mockReset().mockResolvedValue([]);
  mockNotifyPhysicalCtc.mockReset().mockResolvedValue([]);
  mockWriteSubmissionNotification.mockReset().mockResolvedValue(undefined);
});

describe('admin review route', () => {
  it('approves grades without requiring or writing a GWA', async () => {
    const submission = {
      id: 's1',
      coeFileUrl: 'coe.pdf',
      gradeFileUrl: 'grades.pdf',
      flaggedFields: [],
      status: 'PENDING',
      coeStatus: 'APPROVED',
      gradesStatus: 'PENDING',
      generalAverage: null,
      grantee: { status: 'ACTIVE' },
    };

    mockFindUnique.mockResolvedValue(submission);
    mockUpdateMany.mockResolvedValue({ count: 1 });
    mockFindUniqueOrThrow.mockResolvedValue({
      ...submission,
      status: 'PENDING',
      gradesStatus: 'APPROVED',
    });

    const request = createRequest({
      documentType: 'grades',
      action: 'APPROVE',
      reviewNotes: '',
    });

    const response = await POST(request, createContext('s1'));

    expect(response.status).toBe(200);
    expect(mockUpdateMany).toHaveBeenCalled();
    const callArg = mockUpdateMany.mock.calls[0][0];
    expect(callArg).toBeDefined();
    expect(callArg.where).toMatchObject({
      id: 's1',
      status: 'PENDING',
      coeStatus: 'APPROVED',
      gradesStatus: 'PENDING',
    });
    expect(callArg.data.status).toBe('PENDING');
    expect(callArg.data).not.toHaveProperty('generalAverage');
    expect(callArg.data.requiresStrictManualReview).toBe(false);
  });

  it.each([
    { documentType: 'grades', coeStatus: 'PENDING', gradesStatus: 'APPROVED' },
    { documentType: 'coe', coeStatus: 'APPROVED', gradesStatus: 'PENDING' },
  ])('prevents approving an already approved $documentType document', async ({
    documentType,
    coeStatus,
    gradesStatus,
  }) => {
    mockFindUnique.mockResolvedValue({
      id: 's1',
      coeFileUrl: 'coe.pdf',
      gradeFileUrl: 'grades.pdf',
      flaggedFields: [],
      status: 'PENDING',
      coeStatus,
      gradesStatus,
      generalAverage: 90,
      grantee: { generalAverage: 90 },
    });

    const res = await POST(createRequest({
      documentType,
      action: 'APPROVE',
      reviewNotes: 'Please correct the document.',
    }), createContext('s1'));
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.error).toContain('already been approved');
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it('prevents returning a document that is already awaiting re-upload', async () => {
    mockFindUnique.mockResolvedValue({
      id: 's1',
      status: 'PENDING',
      coeStatus: 'RETURNED_FOR_EDIT',
      gradesStatus: 'PENDING',
      flaggedFields: [],
      grantee: { status: 'ACTIVE' },
    });

    const response = await POST(createRequest({
      documentType: 'coe',
      action: 'RETURN_FOR_UPDATE',
      reviewNotes: 'Please correct the document.',
    }), createContext('s1'));
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.error).toBe(
      'This document has already been returned and is awaiting grantee re-upload.'
    );
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it('allows returning the unreturned sibling and sends a notice covering both returned documents', async () => {
    const submission = {
      id: 's1',
      semester: 'First Semester',
      coeFileUrl: 'coe.pdf',
      gradeFileUrl: 'grades.pdf',
      flaggedFields: ['COE'],
      status: 'RETURNED_FOR_EDIT',
      coeStatus: 'RETURNED_FOR_EDIT',
      gradesStatus: 'PENDING',
      reviewNotes: 'Certificate of Enrollment:\nCorrect the enrollment dates.',
      coeReviewNotes: 'Correct the enrollment dates.',
      gradesReviewNotes: null,
      grantee: {
        id: 'g1',
        status: 'ACTIVE',
        userId: 'u1',
        user: { id: 'u1', email: 'grantee@example.com', fullName: 'Test Grantee' },
      },
    };
    mockFindUnique.mockResolvedValue(submission);
    mockUpdateMany.mockResolvedValue({ count: 1 });
    mockFindUniqueOrThrow.mockResolvedValue({
      ...submission,
      flaggedFields: ['COE', 'GRADE_REPORT'],
      gradesStatus: 'RETURNED_FOR_EDIT',
      gradesReviewNotes: 'Upload a clearer report.',
      reviewNotes:
        'Certificate of Enrollment:\nCorrect the enrollment dates.\n\nGrade Report:\nUpload a clearer report.',
    });

    const response = await POST(createRequest({
      documentType: 'grades',
      action: 'RETURN_FOR_UPDATE',
      reviewNotes: 'Upload a clearer report.',
    }), createContext('s1'));

    expect(response.status).toBe(200);
    expect(mockUpdateMany.mock.calls[0][0].data).toMatchObject({
      status: 'RETURNED_FOR_EDIT',
      coeStatus: 'RETURNED_FOR_EDIT',
      gradesStatus: 'RETURNED_FOR_EDIT',
      gradesReviewNotes: 'Upload a clearer report.',
    });
    expect(mockWriteSubmissionNotification).toHaveBeenCalledTimes(1);
    expect(mockWriteSubmissionNotification.mock.calls[0][1]).toMatchObject({
      documentLabel: 'Certificate of Enrollment and Grade Report',
      reviewerNotes: expect.stringContaining('Upload a clearer report.'),
    });
    expect(mockSendReviewEmail).toHaveBeenCalledTimes(1);
    expect(mockSendReviewEmail.mock.calls[0][0]).toMatchObject({
      documentLabel: 'Certificate of Enrollment and Grade Report',
      reviewerNotes: expect.stringContaining('Correct the enrollment dates.'),
    });
  });

  it('commits staged document decisions and notifies once with consolidated notes', async () => {
    const submission = {
      id: 's1',
      semester: 'First Semester',
      coeFileUrl: 'coe.pdf',
      gradeFileUrl: 'grades.pdf',
      flaggedFields: [],
      status: 'PENDING',
      coeStatus: 'PENDING',
      gradesStatus: 'PENDING',
      reviewNotes: null,
      coeReviewNotes: null,
      gradesReviewNotes: null,
      requiresStrictManualReview: true,
      grantee: {
        id: 'g1',
        status: 'ACTIVE',
        userId: 'u1',
        user: { id: 'u1', email: 'grantee@example.com', fullName: 'Test Grantee' },
      },
    };
    mockFindUnique.mockResolvedValue(submission);
    mockUpdateMany.mockResolvedValue({ count: 1 });
    mockFindUniqueOrThrow.mockResolvedValue({
      ...submission,
      status: 'RETURNED_FOR_EDIT',
      coeStatus: 'RETURNED_FOR_EDIT',
      gradesStatus: 'APPROVED',
      flaggedFields: ['COE'],
      coeReviewNotes: 'Correct the enrollment dates.',
      reviewNotes: 'Certificate of Enrollment:\nCorrect the enrollment dates.',
    });

    const response = await POST(createRequest({
      action: 'COMMIT_PACKAGE_REVIEW',
      coeDecision: 'RETURN',
      coeNotes: 'Correct the enrollment dates.',
      gradeDecision: 'APPROVED',
      gradeNotes: '',
    }), createContext('s1'));

    expect(response.status).toBe(200);
    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockUpdateMany.mock.calls[0][0].data).toMatchObject({
      status: 'RETURNED_FOR_EDIT',
      coeStatus: 'RETURNED_FOR_EDIT',
      gradesStatus: 'APPROVED',
      coeReviewNotes: 'Correct the enrollment dates.',
      gradesReviewNotes: null,
      flaggedFields: ['COE'],
    });
    expect(mockWriteSubmissionNotification).toHaveBeenCalledTimes(1);
    expect(mockSendReviewEmail).toHaveBeenCalledTimes(1);
    expect(mockNotifyPhysicalCtc).not.toHaveBeenCalled();
  });

  it('moves a fully approved package to physical CTC verification and notifies the grantee', async () => {
    const submission = {
      id: 's1',
      semester: 'First Semester',
      coeFileUrl: 'coe.pdf',
      gradeFileUrl: 'grades.pdf',
      flaggedFields: [],
      status: 'PENDING',
      coeStatus: 'PENDING',
      gradesStatus: 'PENDING',
      reviewNotes: null,
      coeReviewNotes: null,
      gradesReviewNotes: null,
      requiresStrictManualReview: true,
      grantee: {
        id: 'g1',
        status: 'ACTIVE',
        userId: 'u1',
        user: { id: 'u1', email: 'grantee@example.com', fullName: 'Test Grantee' },
      },
    };
    mockFindUnique.mockResolvedValue(submission);
    mockUpdateMany.mockResolvedValue({ count: 1 });
    mockFindUniqueOrThrow.mockResolvedValue({
      ...submission,
      status: 'AWAITING_PHYSICAL_CTC',
      coeStatus: 'APPROVED',
      gradesStatus: 'APPROVED',
    });

    const response = await POST(createRequest({
      action: 'COMMIT_PACKAGE_REVIEW',
      coeDecision: 'APPROVED',
      coeNotes: '',
      gradeDecision: 'APPROVED',
      gradeNotes: '',
    }), createContext('s1'));

    expect(response.status).toBe(200);
    expect(mockUpdateMany.mock.calls[0][0].data).toMatchObject({
      status: 'AWAITING_PHYSICAL_CTC',
      coeStatus: 'APPROVED',
      gradesStatus: 'APPROVED',
      requiresStrictManualReview: false,
    });
    expect(mockNotifyPhysicalCtc).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'requested', submissionId: 's1' }),
    );
    expect(mockWriteSubmissionNotification).not.toHaveBeenCalled();
    expect(mockSendReviewEmail).not.toHaveBeenCalled();
  });

  it('requires review notes on each staged return before committing', async () => {
    mockFindUnique.mockResolvedValue({
      id: 's1',
      status: 'PENDING',
      coeStatus: 'PENDING',
      gradesStatus: 'PENDING',
      flaggedFields: [],
      grantee: {
        status: 'ACTIVE',
        userId: 'u1',
        user: { id: 'u1', email: 'grantee@example.com', fullName: 'Test Grantee' },
      },
    });

    const response = await POST(createRequest({
      action: 'COMMIT_PACKAGE_REVIEW',
      coeDecision: 'RETURN',
      coeNotes: '   ',
      gradeDecision: 'APPROVED',
      gradeNotes: '',
    }), createContext('s1'));
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.error).toContain('Review notes are required');
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });
});
