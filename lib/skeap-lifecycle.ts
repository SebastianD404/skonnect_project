export interface SkeapLifecycleState {
  label:
    | "Active Scholar"
    | "Graduated"
    | "Revoked"
    | "Waitlisted"
    | "Pending Application"
    | "KK Profile Only";
  className: string;
  lockArchive: boolean;
  granteeStatus: string | null;
  applicationStatus: string | null;
}

function normalizeStatus(status?: string | null) {
  return status?.trim().toUpperCase().replace(/[\s-]+/g, "_") || null;
}

export function getSkeapLifecycleState(
  granteeStatus?: string | null,
  applicationStatus?: string | null,
): SkeapLifecycleState {
  const grantee = normalizeStatus(granteeStatus);
  const application = normalizeStatus(applicationStatus);

  if (grantee === "ACTIVE" || grantee === "PROBATIONARY") {
    return {
      label: "Active Scholar",
      className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
      lockArchive: true,
      granteeStatus: grantee,
      applicationStatus: application,
    };
  }
  if (grantee === "GRADUATED") {
    return {
      label: "Graduated",
      className: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
      lockArchive: false,
      granteeStatus: grantee,
      applicationStatus: application,
    };
  }
  if (grantee === "REVOKED") {
    return {
      label: "Revoked",
      className: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
      lockArchive: false,
      granteeStatus: grantee,
      applicationStatus: application,
    };
  }
  if (application === "WAITLISTED") {
    return {
      label: "Waitlisted",
      className: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
      lockArchive: true,
      granteeStatus: grantee,
      applicationStatus: application,
    };
  }
  if (
    application === "PENDING" ||
    application === "UNDER_REVIEW" ||
    application === "AWAITING_PHYSICAL_CTC" ||
    application === "PRE_QUALIFIED" ||
    application === "RETURNED_FOR_EDIT"
  ) {
    return {
      label: "Pending Application",
      className: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200",
      lockArchive: true,
      granteeStatus: grantee,
      applicationStatus: application,
    };
  }
  if (application === "APPROVED") {
    return {
      label: "Active Scholar",
      className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
      lockArchive: true,
      granteeStatus: grantee,
      applicationStatus: application,
    };
  }
  return {
    label: "KK Profile Only",
    className: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
    lockArchive: false,
    granteeStatus: grantee,
    applicationStatus: application,
  };
}
