import { redirect } from 'next/navigation';
import Link from 'next/link';
import { backendGet } from '../../../lib/backend';
import PlatformReviewQueue from '../../components/platform-review-queue';
import styles from './supplier-review.module.css';

export default async function SupplierReviewPage() {
  const [result, session, platformRole] = await Promise.all([
    backendGet('/vendor/verification/cases/queue'),
    backendGet('/auth/me'),
    backendGet('/platform-access/me'),
  ]);
  if (result.status === 401) redirect('/login');
  if (result.status === 403) {
    return <main className={styles.page}>
      <p className={styles.eyebrow}>Platform review</p>
      <h1>Supplier verification</h1>
      <p className={styles.intro}>This area is available to active platform reviewers.</p>
      <div className={styles.notice} role="alert">Your account does not have platform reviewer access.</div>
    </main>;
  }
  if (result.status !== 200 || !Array.isArray(result.data)) {
    return <main className={styles.page}>
      <p className={styles.eyebrow}>Platform review</p>
      <h1>Supplier verification</h1>
      <p className={styles.notice} role="alert">The verification queue could not be loaded. Refresh to try again.</p>
    </main>;
  }
  return <main className={styles.page}>
    <p className={styles.eyebrow}>Platform review</p>
    <h1>Supplier verification queue</h1>
    <p className={styles.intro}>Cases the OCR could not decide, ordered from oldest to newest.</p>
    {platformRole.status === 200 && (platformRole.data as { isPlatformAdmin?: boolean } | null)?.isPlatformAdmin && <p><Link href="/workspace/platform-access">Manage platform reviewers</Link></p>}
    <PlatformReviewQueue
      initialCases={result.data}
      reviewerId={session.data && typeof session.data === 'object' && 'id' in session.data ? String(session.data.id) : undefined}
    />
  </main>;
}
