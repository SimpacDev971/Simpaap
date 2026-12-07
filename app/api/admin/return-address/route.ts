// app/api/admin/return-address/route.ts
// Adresse de retour des AR (recommandés) d'un tenant
// SUPERADMIN : tous les tenants — ADMIN : uniquement son tenant
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { canAccessTenantSubdomain } from '@/lib/auth/apiGuards';
import prisma from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';

const FIELDS = ['retourNom', 'retourAd1', 'retourAd2', 'retourCp', 'retourVille'] as const;
const MAX_LENGTH = 100;

async function authorize(subdomain: string | null) {
  const session = await getServerSession(authOptions);
  if (!session || (session.user.role !== 'SUPERADMIN' && session.user.role !== 'ADMIN')) {
    return { error: NextResponse.json({ error: 'Accès refusé' }, { status: 403 }) };
  }
  if (!subdomain) {
    return { error: NextResponse.json({ error: 'tenant manquant' }, { status: 400 }) };
  }
  if (!canAccessTenantSubdomain(session, subdomain)) {
    return { error: NextResponse.json({ error: 'Accès refusé' }, { status: 403 }) };
  }
  return { session };
}

const select = {
  name: true,
  subdomain: true,
  retourNom: true,
  retourAd1: true,
  retourAd2: true,
  retourCp: true,
  retourVille: true,
};

export async function GET(req: NextRequest) {
  const subdomain = req.nextUrl.searchParams.get('tenant');
  const auth = await authorize(subdomain);
  if (auth.error) return auth.error;

  const tenant = await prisma.tenant.findUnique({ where: { subdomain: subdomain! }, select });
  if (!tenant) {
    return NextResponse.json({ error: 'Tenant introuvable' }, { status: 404 });
  }
  return NextResponse.json(tenant);
}

export async function PUT(req: NextRequest) {
  const subdomain = req.nextUrl.searchParams.get('tenant');
  const auth = await authorize(subdomain);
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Corps invalide' }, { status: 400 });
  }

  const data: Record<string, string | null> = {};
  for (const field of FIELDS) {
    const value = body[field];
    if (value === undefined || value === null) {
      data[field] = null;
      continue;
    }
    if (typeof value !== 'string' || value.length > MAX_LENGTH) {
      return NextResponse.json({ error: `Champ ${field} invalide` }, { status: 400 });
    }
    data[field] = value.trim() || null;
  }

  try {
    const tenant = await prisma.tenant.update({ where: { subdomain: subdomain! }, data, select });
    return NextResponse.json(tenant);
  } catch (error) {
    console.error('Erreur mise à jour adresse retour:', error);
    return NextResponse.json({ error: 'Tenant introuvable' }, { status: 404 });
  }
}
