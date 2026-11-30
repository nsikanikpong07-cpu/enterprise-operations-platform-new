import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { sameOrigin } from '../../../lib/origin';

const backend = () => process.env.BACKEND_URL ?? 'http://127.0.0.1:3001';
const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

async function sessionToken() {
  return (await cookies()).get('enterprise_session')?.value;
}

async function forward(path: string, token: string, init?: RequestInit) {
  const response = await fetch(`${backend()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => null);
  return NextResponse.json(response.ok ? data : { message: data?.message ?? 'The reviewer service could not complete this request.' }, { status: response.status });
}

export async function GET(request: Request) {
  const token = await sessionToken();
  if (!token) return NextResponse.json({ message: 'Please sign in.' }, { status: 401 });
  const query = new URL(request.url).searchParams;
  const caseId = query.get('caseId');
  if (caseId) {
    if (!isUuid(caseId)) return NextResponse.json({ message: 'Invalid verification case.' }, { status: 400 });
    try {
      const [caseResponse, docsResponse] = await Promise.all([
        fetch(`${backend()}/vendor/verification/cases/${encodeURIComponent(caseId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }),
        fetch(`${backend()}/vendor/verification/cases/${encodeURIComponent(caseId)}/documents`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }),
      ]);
      const [verificationCase, documents] = await Promise.all([
        caseResponse.json().catch(() => null),
        docsResponse.json().catch(() => null),
      ]);
      if (!caseResponse.ok) return NextResponse.json({ message: verificationCase?.message ?? 'Could not load this case.' }, { status: caseResponse.status });
      if (!docsResponse.ok) return NextResponse.json({ message: documents?.message ?? 'Could not load the certificate.' }, { status: docsResponse.status });
      return NextResponse.json({ verificationCase, documents: Array.isArray(documents) ? documents : [] });
    } catch {
      return NextResponse.json({ message: 'Verification service unavailable.' }, { status: 503 });
    }
  }

  if (query.get('queue') !== '1') return NextResponse.json({ message: 'Choose the reviewer queue.' }, { status: 400 });
  return forward('/vendor/verification/cases/queue', token);
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Request origin is not allowed.' }, { status: 403 });
  const token = await sessionToken();
  if (!token) return NextResponse.json({ message: 'Please sign in.' }, { status: 401 });
  let input: Record<string, unknown>;
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    input = value as Record<string, unknown>;
  } catch {
    return NextResponse.json({ message: 'Invalid request.' }, { status: 400 });
  }

  if (!isUuid(input.caseId)) return NextResponse.json({ message: 'Invalid verification case.' }, { status: 400 });
  if (input.action === 'take') {
    return forward(`/vendor/verification/cases/${encodeURIComponent(input.caseId)}/take`, token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
  }

  if (input.action === 'decision' && ['approved', 'rejected', 'requires_changes'].includes(String(input.reviewDecision))) {
    if (typeof input.reviewerNote !== 'undefined' && (typeof input.reviewerNote !== 'string' || input.reviewerNote.length > 2000)) {
      return NextResponse.json({ message: 'Reviewer notes must be 2,000 characters or fewer.' }, { status: 400 });
    }
    return forward(`/vendor/verification/cases/${encodeURIComponent(input.caseId)}`, token, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewDecision: input.reviewDecision, reviewerNote: input.reviewerNote }),
    });
  }
  return NextResponse.json({ message: 'Choose a valid reviewer action.' }, { status: 400 });
}
