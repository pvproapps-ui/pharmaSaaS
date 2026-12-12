import { Redirect } from 'expo-router';
import { useSession } from '@/lib/session';

/** App start ("/"): signed-in staff go to Home, everyone else to sign-in */
export default function Index() {
  const { user } = useSession();
  return <Redirect href={user ? '/home' : '/sign-in'} />;
}
