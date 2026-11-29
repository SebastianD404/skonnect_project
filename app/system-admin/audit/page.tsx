import { prisma } from "@/lib/prisma";
import { getAuditStartDate } from "@/lib/audit/time-range";
import { normalizeAdminTablePageSize } from "@/lib/admin-pagination";
import AuditLogsTable from "./AuditLogsTable";
import SystemAdminPageHeader from "../components/SystemAdminPageHeader";

export default async function SystemAdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[]; pageSize?: string | string[] }>;
}) {
  const resolvedSearchParams = await searchParams;
  const rawPage = Array.isArray(resolvedSearchParams.page) ? resolvedSearchParams.page[0] : resolvedSearchParams.page;
  const rawPageSize = Array.isArray(resolvedSearchParams.pageSize)
    ? resolvedSearchParams.pageSize[0]
    : resolvedSearchParams.pageSize;
  const requestedPage = Number(rawPage || 1);
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, requestedPage) : 1;
  const requestedPageSize = Number(rawPageSize);
  const pageSize = normalizeAdminTablePageSize(requestedPageSize);
  const startDate = getAuditStartDate("30d");
  const where = startDate ? { createdAt: { gte: startDate } } : undefined;
  const totalCount = await prisma.auditLog.count({ where });
  const audits = await prisma.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      action: true,
      actorId: true,
      targetTable: true,
      targetId: true,
      beforeData: true,
      afterData: true,
      metadata: true,
      meta: true,
      createdAt: true,
      actor: {
        select: {
          fullName: true,
          email: true,
        },
      },
    },
  });

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-6 sm:gap-8">
      <SystemAdminPageHeader
        section="Audit Logs"
        title="Audit Logs"
        subtitle="Review recorded changes across the platform for compliance and accountability."
      />

      <AuditLogsTable
        page={page}
        pageSize={pageSize}
        totalCount={totalCount}
        audits={audits.map((audit) => ({
          id: audit.id,
          action: audit.action,
          actorId: audit.actorId,
          targetTable: audit.targetTable,
          targetId: audit.targetId,
          beforeData: audit.beforeData,
          afterData: audit.afterData,
          metadata: audit.metadata,
          meta: audit.meta,
          createdAt: audit.createdAt.toISOString(),
          actorFullName: audit.actor.fullName,
          actorEmail: audit.actor.email,
        }))}
      />
    </div>
  );
}
