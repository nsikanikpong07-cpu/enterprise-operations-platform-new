'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';

type Invitation = { email: string; firstName: string; lastName: string; role: string; requiresPassword: boolean };

export default function PlatformInvitationPage() {
  const token = useRef('');
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [message, setMessage] = useState('Checking your invitation…');
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const value = new URL(window.location.href).searchParams.get('token') ?? '';
    token.current = value;
    window.history.replaceState(null, '', window.location.pathname);
    if (!value) { setMessage('This invitation link is missing its token. Ask the platform admin for a new invitation.'); return; }
    fetch(`/api/platform-invitation?token=${encodeURIComponent(value)}`, { cache: 'no-store' })
      .then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.message ?? 'This invitation is invalid or expired.'); setInvitation(data); setMessage(''); })
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'This invitation could not be checked.'));
  }, []);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (invitation?.requiresPassword && data.get('newPassword') !== data.get('confirmPassword')) { setMessage('The passwords do not match.'); return; }
    setPending(true); setMessage('');
    try {
      const response = await fetch('/api/platform-invitation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token.current, ...(invitation?.requiresPassword ? { newPassword: data.get('newPassword') } : {}) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(Array.isArray(result.message) ? result.message.join(' ') : result.message ?? 'The invitation could not be accepted.');
      setDone(true); token.current = ''; setMessage(result.message ?? 'Platform access is set up.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The invitation could not be accepted.'); }
    finally { setPending(false); }
  }

  return <main className="auth-page"><section className="auth-card">
    <Link href="/login">Back to sign in</Link>
    <div className="auth-brand"><span>IM</span><strong>IMPRESSOR</strong></div>
    <h1>Platform invitation</h1>
    {invitation && !done && <>
      <p>You’ve been invited as a <strong>{invitation.role === 'platform_admin' ? 'platform admin' : 'platform reviewer'}</strong>.</p>
      <p><strong>{invitation.firstName} {invitation.lastName}</strong><br />{invitation.email}</p>
      <form className="form" onSubmit={accept}>
        {invitation.requiresPassword ? <>
          <label htmlFor="invite-password">Create password</label><input id="invite-password" name="newPassword" type="password" minLength={15} maxLength={128} autoComplete="new-password" required />
          <label htmlFor="invite-confirm">Confirm password</label><input id="invite-confirm" name="confirmPassword" type="password" minLength={15} maxLength={128} autoComplete="new-password" required />
          <p className="hint">Use at least 15 characters. Your invitation expires after 24 hours.</p>
        </> : <p className="hint">This email already has an account. Accepting adds platform access to it; continue signing in with your existing password.</p>}
        <button className="button primary" disabled={pending}>{pending ? 'Setting up access…' : 'Accept invitation'}</button>
      </form>
    </>}
    {done && <p><Link className="button primary" href="/login">Continue to sign in</Link></p>}
    {message && <p role="status">{message}</p>}
  </section></main>;
}
