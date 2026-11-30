import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { sameOrigin } from '../../../lib/origin';

const backend = () => process.env.BACKEND_URL ?? 'http://127.0.0.1:3001';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function forward(path: string, token: string, init?: RequestInit) {
  try {
    const response = await fetch(`${backend()}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) }, cache: 'no-store' });
    const data = await response.json().catch(() => null);
    return NextResponse.json(data ?? { message: response.ok ? 'Request completed.' : 'Platform access request failed.' }, { status: response.status });
  } catch {
    return NextResponse.json({ message: 'Platform access service is unavailable.' }, { status: 503 });
  }
}

export async function GET(request: Request) {
  const token = (await cookies()).get('enterprise_session')?.value;
  if (!token) return NextResponse.json({ message: 'Please sign in.' }, { status: 401 });
  const view = new URL(request.url).searchParams.get('view');
  if (view === 'me') return forward('/platform-access/me', token);
  if (view === 'reviewers') return forward('/platform-access/admin/reviewers', token);
  return NextResponse.json({ message: 'Choose a platform access view.' }, { status: 400 });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Request origin is not allowed.' }, { status: 403 });
  const token = (await cookies()).get('enterprise_session')?.value;
  if (!token) return NextResponse.json({ message: 'Please sign in.' }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    body = value as Record<string, unknown>;
  } catch { return NextResponse.json({ message: 'Invalid request.' }, { status: 400 }); }
  if (body.action !== 'invite' || typeof body.email !== 'string' || typeof body.firstName !== 'string' || typeof body.lastName !== 'string') {
    if (body.action === 'promote' && typeof body.userId === 'string' && uuid.test(body.userId)) {
      return forward(`/platform-access/admin/reviewers/${encodeURIComponent(body.userId)}/promote-admin`, token, { method: 'POST' });
    }
    return NextResponse.json({ message: 'Enter the reviewer email, first name and last name.' }, { status: 400 });
  }
  return forward('/platform-access/admin/invitations', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: body.email, firstName: body.firstName, lastName: body.lastName }) });
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Request origin is not allowed.' }, { status: 403 });
  const token = (await cookies()).get('enterprise_session')?.value;
  if (!token) return NextResponse.json({ message: 'Please sign in.' }, { status: 401 });
  let body: Record<string, unknown>;
  try { const value: unknown = await request.json(); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); body = value as Record<string, unknown>; }
  catch { return NextResponse.json({ message: 'Invalid request.' }, { status: 400 }); }
  if (typeof body.userId !== 'string' || !uuid.test(body.userId) || !['active', 'inactive'].includes(String(body.status))) {
    return NextResponse.json({ message: 'Choose a valid reviewer and status.' }, { status: 400 });
  }
  return forward(`/platform-access/admin/reviewers/${encodeURIComponent(body.userId)}/status`, token, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: body.status }) });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Request origin is not allowed.' }, { status: 403 });
  const token = (await cookies()).get('enterprise_session')?.value;
  if (!token) return NextResponse.json({ message: 'Please sign in.' }, { status: 401 });
  let body: Record<string, unknown>;
  try { const value: unknown = await request.json(); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); body = value as Record<string, unknown>; }
  catch { return NextResponse.json({ message: 'Invalid request.' }, { status: 400 }); }
  if (typeof body.invitationId !== 'string' || !uuid.test(body.invitationId)) return NextResponse.json({ message: 'Choose a valid invitation.' }, { status: 400 });
  return forward(`/platform-access/admin/invitations/${encodeURIComponent(body.invitationId)}`, token, { method: 'DELETE' });
}
