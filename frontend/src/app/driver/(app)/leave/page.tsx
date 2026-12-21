import { LeaveView } from '@/components/driver/LeaveView';
import { PageTitle } from '@/components/driver/DriverParts';

export default function DriverLeavePage() {
  return (
    <>
      <PageTitle subtitle="Ask your transporter for days off and see their answer.">Leave</PageTitle>
      <LeaveView />
    </>
  );
}
