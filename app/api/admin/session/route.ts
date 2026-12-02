import { NextRequest, NextResponse } from 'next/server';
import { firebaseConfig } from '@/lib/firebase';
import {
  ADMIN_SESSION_COOKIE,
  issueAdminSessionValue,
  verifyFirebaseIdTokenJwt,
} from '@/lib/admin-session';

const FIREBASE_PROJECT_ID =
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || firebaseConfig.projectId || 'ifaqa-herbal-remedies';

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as { idToken?: string } | null;
    const idToken = (body?.idToken || '').trim();
    if (!idToken) {
      return NextResponse.json({ error: 'Missing authentication token.' }, { status: 400 });
    }

    // 1. Verify Firebase ID token cryptographically via Google public JWKs (no API key referer dependency)
    const verifiedToken = await verifyFirebaseIdTokenJwt(idToken);
    if (!verifiedToken) {
      return NextResponse.json({ error: 'Invalid or expired Firebase session.' }, { status: 401 });
    }

    const { uid, adminClaim: hasAdminClaim } = verifiedToken;

    // 2. Verify Firestore admins/{uid} clearance using user's own token against firestore.rules
    if (!hasAdminClaim) {
      const adminDocRes = await fetch(
        `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admins/${encodeURIComponent(uid)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${idToken}`, Accept: 'application/json' },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (!adminDocRes.ok) {
        return NextResponse.json(
          { error: 'FORBIDDEN: Account does not hold active admin clearance.' },
          { status: 403 }
        );
      }
      const adminDocJson = (await adminDocRes.json()) as {
        fields?: { isActive?: { booleanValue?: boolean } };
      };
      if (adminDocJson?.fields?.isActive?.booleanValue === false) {
        return NextResponse.json(
          { error: 'FORBIDDEN: Admin account is deactivated.' },
          { status: 403 }
        );
      }
    }

    const cookieValue = await issueAdminSessionValue(uid, idToken);
    const isHttps =
      request.nextUrl.protocol === 'https:' ||
      request.headers.get('x-forwarded-proto') === 'https';

    const response = NextResponse.json({ ok: true, uid });
    response.cookies.set({
      name: ADMIN_SESSION_COOKIE,
      value: cookieValue,
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps && process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 24 * 60 * 60,
    });
    return response;
  } catch (err) {
    console.warn('[Admin Session Error]', err);
    return NextResponse.json({ error: 'Unable to establish admin session.' }, { status: 500 });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: ADMIN_SESSION_COOKIE,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
