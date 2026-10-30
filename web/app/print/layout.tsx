import { AuthProvider } from '@/lib/auth';
import { Spinner } from '@/components/ui';

export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <AuthProvider fallback={<Spinner />}>{children}</AuthProvider>;
}
