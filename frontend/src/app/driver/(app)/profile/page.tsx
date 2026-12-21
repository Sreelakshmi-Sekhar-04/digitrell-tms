import { ProfileView } from '@/components/driver/ProfileView';
import { PageTitle } from '@/components/driver/DriverParts';

export default function DriverProfilePage() {
  return (
    <>
      <PageTitle subtitle="Your details, licence, UPI ID and password.">Profile</PageTitle>
      <ProfileView />
    </>
  );
}
