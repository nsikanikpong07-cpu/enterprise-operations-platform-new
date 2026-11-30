import { redirect } from 'next/navigation';
import { backendGet } from '../../../lib/backend';
import PlatformAccessPanel from '../../components/platform-access-panel';
import styles from './platform-access.module.css';

export default async function PlatformAccessPage() {
  const [identity, result] = await Promise.all([
    backendGet('/platform-access/me'),
    backendGet('/platform-access/admin/reviewers'),
  ]);
  if (identity.status === 401 || result.status === 401) redirect('/login');
  const identityData = identity.data as { isPlatformAdmin?: boolean } | null;
  if (identity.status !== 200 || !identityData?.isPlatformAdmin) return <main className={styles.page}><h1>Platform access</h1><p className={styles.notice}>This screen is restricted to active platform admins.</p></main>;
  if (result.status !== 200 || !result.data || typeof result.data !== 'object') return <main className={styles.page}><h1>Platform access</h1><p className={styles.notice}>Reviewer accounts could not be loaded. Refresh to try again.</p></main>;
  const data = result.data as { reviewers?: unknown[]; invitations?: unknown[] };
  return <main className={styles.page}>
    <p className={styles.eyebrow}>Platform administration</p>
    <h1>Reviewer access</h1>
    <p className={styles.intro}>Invite reviewers to their work email, manage active access, and review pending invitations. Only platform admins can make these changes.</p>
    <PlatformAccessPanel initialReviewers={data.reviewers ?? []} initialInvitations={data.invitations ?? []} />
  </main>;
}
