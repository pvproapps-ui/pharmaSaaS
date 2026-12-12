import { Redirect } from 'expo-router';

/** Unknown links (old notifications, typos) go to the start page instead of an error screen */
export default function NotFound() {
  return <Redirect href="/" />;
}
