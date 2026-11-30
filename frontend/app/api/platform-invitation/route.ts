import { NextResponse } from 'next/server';
import { sameOrigin } from '../../../lib/origin';

const backend = () => process.env.BACKEND_URL ?? 'http://127.0.0.1:3001';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  if (!tokenPattern.test(token)) return NextResponse.json({ message: 'Invitation link is invalid.' }, { status: 400 });
  try {
    const response = await fetch(`${backend()}/platform-access/invitation?token=${encodeURIComponent(token)}`, { cache: 'no-store' });
    const data = await response.json().catch(() => null);
    return NextResponse.json(data ?? { message: 'Invitation could not be checked.' }, { status: response.status });
  } catch { return NextResponse.json({ message: 'Platform access service is unavailable.' }, { status: 503 }); }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ message: 'Request origin is not allowed.' }, { status: 403 });
  let body: Record<string, unknown>;
  try { const value: unknown = await request.json(); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); body = value as Record<string, unknown>; }
  catch { return NextResponse.json({ message: 'Invalid request.' }, { status: 400 }); }
  if (typeof body.token !== 'string' || !tokenPattern.test(body.token) || (typeof body.newPassword !== 'undefined' && typeof body.newPassword !== 'string')) {
    return NextResponse.json({ message: 'Invitation details are invalid.' }, { status: 400 });
  }
  try {
    const response = await fetch(`${backend()}/platform-access/accept`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: body.token, newPassword: body.newPassword }), cache: 'no-store' });
    const data = await response.json().catch(() => null);
    return NextResponse.json(data ?? { message: 'Invitation could not be accepted.' }, { status: response.status });
  } catch { return NextResponse.json({ message: 'Platform access service is unavailable.' }, { status: 503 }); }
}
