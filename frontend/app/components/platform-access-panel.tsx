'use client';

import { useState, type FormEvent } from 'react';
import styles from '../workspace/platform-access/platform-access.module.css';

type Reviewer = { id: string; email: string; first_name: string; last_name: string; is_active: boolean; is_platform_admin: boolean; granted_at: string };
type Invitation = { id: string; email: string; first_name: string; last_name: string; expires_at: string; status: string };

export default function PlatformAccessPanel({ initialReviewers, initialInvitations }: { initialReviewers: unknown[]; initialInvitations: unknown[] }) {
  const [reviewers, setReviewers] = useState(initialReviewers as Reviewer[]);
  const [invitations, setInvitations] = useState(initialInvitations as Invitation[]);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  async function mutate(url: string, method: 'POST' | 'PATCH' | 'DELETE', body: object) {
    const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(Array.isArray(result.message) ? result.message.join(' ') : result.message ?? 'The request could not be completed.');
    return result;
  }

  async function refresh() {
    const response = await fetch('/api/platform-access?view=reviewers', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message ?? 'Could not refresh reviewer access.');
    setReviewers(Array.isArray(result.reviewers) ? result.reviewers : []);
    setInvitations(Array.isArray(result.invitations) ? result.invitations : []);
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true); setMessage('');
    try {
      const result = await mutate('/api/platform-access', 'POST', { action: 'invite', email: data.get('email'), firstName: data.get('firstName'), lastName: data.get('lastName') });
      form.reset();
      setMessage(`Invitation queued for ${result.email}. It expires in 24 hours.`);
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Invitation could not be sent.'); }
    finally { setPending(false); }
  }

  async function setStatus(userId: string, status: 'active' | 'inactive') {
    setPending(true); setMessage('');
    try { const result = await mutate('/api/platform-access', 'PATCH', { userId, status }); setMessage(result.message); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Reviewer status could not be changed.'); }
    finally { setPending(false); }
  }

  async function promote(userId: string) {
    if (!window.confirm('Promote this reviewer to platform admin? They will be able to invite and manage reviewers.')) return;
    setPending(true); setMessage('');
    try { const result = await mutate('/api/platform-access', 'POST', { action: 'promote', userId }); setMessage(result.message); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Reviewer could not be promoted.'); }
    finally { setPending(false); }
  }

  async function revoke(invitationId: string) {
    setPending(true); setMessage('');
    try { const result = await mutate('/api/platform-access', 'DELETE', { invitationId }); setMessage(result.message); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Invitation could not be revoked.'); }
    finally { setPending(false); }
  }

  return <div className={styles.layout}>
    <section className={styles.card}>
      <h2>Invite a reviewer</h2>
      <p>We’ll send a private setup link to the reviewer’s work email. The link expires after 24 hours.</p>
      <form className={styles.form} onSubmit={invite}>
        <label>Work email<input name="email" type="email" autoComplete="email" maxLength={255} required /></label>
        <div className={styles.nameRow}>
          <label>First name<input name="firstName" autoComplete="given-name" maxLength={100} required /></label>
          <label>Last name<input name="lastName" autoComplete="family-name" maxLength={100} required /></label>
        </div>
        <button className={styles.primary} disabled={pending}>{pending ? 'Please wait…' : 'Send invitation'}</button>
      </form>
    </section>

    <section className={styles.card}>
      <h2>Reviewer accounts <span>{reviewers.length}</span></h2>
      {reviewers.length ? <div className={styles.list}>{reviewers.map((reviewer) => <article className={styles.row} key={reviewer.id}>
        <div><strong>{reviewer.first_name} {reviewer.last_name}</strong><small>{reviewer.email}</small></div>
        <span className={reviewer.is_platform_admin ? styles.admin : reviewer.is_active ? styles.active : styles.inactive}>{reviewer.is_platform_admin ? 'Platform admin' : reviewer.is_active ? 'Active reviewer' : 'Inactive'}</span>
        {reviewer.is_platform_admin ? <span className={styles.adminNote}>Admin access is managed separately.</span> : <div className={styles.actions}>
          <button className={styles.secondary} disabled={pending} onClick={() => void setStatus(reviewer.id, reviewer.is_active ? 'inactive' : 'active')}>{reviewer.is_active ? 'Deactivate' : 'Reactivate'}</button>
          {reviewer.is_active && <button className={styles.secondary} disabled={pending} onClick={() => void promote(reviewer.id)}>Promote to admin</button>}
        </div>}
      </article>)}</div> : <p className={styles.empty}>No reviewer accounts yet.</p>}
    </section>

    <section className={styles.card}>
      <h2>Pending invitations <span>{invitations.length}</span></h2>
      {invitations.length ? <div className={styles.list}>{invitations.map((invitation) => <article className={styles.row} key={invitation.id}>
        <div><strong>{invitation.first_name} {invitation.last_name}</strong><small>{invitation.email}</small></div>
        <span className={invitation.status === 'expired' ? styles.inactive : styles.pending}>{invitation.status === 'expired' ? 'Expired' : `Expires ${new Date(invitation.expires_at).toLocaleString()}`}</span>
        <button className={styles.secondary} disabled={pending} onClick={() => void revoke(invitation.id)}>Revoke</button>
      </article>)}</div> : <p className={styles.empty}>No pending invitations.</p>}
    </section>
    {message && <p className={styles.message} role="status">{message}</p>}
  </div>;
}
