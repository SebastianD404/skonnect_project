import GranteeDashboardContent from "./GranteeDashboardContent";
import GranteeDataRefresh from "./GranteeDataRefresh";
import { getGranteeComplianceProbationDays } from "@/lib/skeap-compliance-probation";

export default async function GranteeDashboardPage() {
  const complianceProbationDays = await getGranteeComplianceProbationDays();

  return (
    <>
      <GranteeDataRefresh />
      <GranteeDashboardContent complianceProbationDays={complianceProbationDays} />
    </>
  );
}
