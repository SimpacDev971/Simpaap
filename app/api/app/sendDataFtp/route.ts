// app/api/app/sendDataFtp/route.ts — dépôt local sur le serveur
// Les PDF et le metadata sont écrits dans DEPOSIT_DIR ; un cron externe vient les récupérer.
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { canAccessTenantSubdomain } from '@/lib/auth/apiGuards';
import prisma from '@/lib/prisma';
import { createWriteStream } from 'fs';
import { mkdir, rename, rm, writeFile } from 'fs/promises';
import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

// ==============================
// CONFIGURATIONS
// ==============================
const WRITE_CONTROL_FILE = false;     // active/désactive control.json
const SUB_FOLDER = false;     // active/désactive sous dossier
// ==============================

// Répertoire de dépôt sur le serveur (chemin absolu, hors httpdocs)
const DEPOSIT_DIR = process.env.DEPOSIT_DIR;

// Noms de fichiers venant du client : lettres, chiffres, _ et - uniquement (pas de ../)
const SAFE_NAME = /^[\w-]{1,128}$/;

// Écrit d'abord en .part puis renomme : le cron ne voit jamais un fichier à moitié écrit
async function writeAtomic(target: string, source: Readable | Buffer) {
  const tmp = `${target}.part`;
  try {
    if (Buffer.isBuffer(source)) {
      await writeFile(tmp, source, { mode: 0o640 });
    } else {
      await pipeline(source, createWriteStream(tmp, { mode: 0o640 }));
    }
    await rename(tmp, target);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

export async function POST(request: NextRequest) {
  // Session obligatoire : un dépôt déclenche une impression facturée
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!DEPOSIT_DIR || !path.isAbsolute(DEPOSIT_DIR)) {
    console.error('DEPOSIT_DIR non défini ou non absolu');
    return NextResponse.json({ success: false, error: 'Dépôt non configuré' }, { status: 500 });
  }

  let printItemId: string | null = null;
  const writtenFiles: string[] = [];

  try {
      // Récupération du formData
      const formData = await request.formData();
      const jsonData = formData.get("metadata") as string;

      if (!jsonData) {
          return NextResponse.json({ error: "metadata manquant" }, { status: 400 });
      }

      const metadata = JSON.parse(jsonData);

      // Extraction dynamique des fichiers PDF
      const pdfFiles: { id: string; file: File }[] = [];
      formData.forEach((value, key) => {
          if (value instanceof File) pdfFiles.push({ id: key, file: value });
      });

      if (pdfFiles.length === 0) {
          return NextResponse.json({ error: "Aucun fichier PDF reçu" }, { status: 400 });
      }

      const uniqueKey = metadata.meta?.uniqueKey ? String(metadata.meta.uniqueKey) : "";
      if ((uniqueKey && !SAFE_NAME.test(uniqueKey)) || pdfFiles.some(f => !SAFE_NAME.test(f.id))) {
          return NextResponse.json({ error: "Nom de fichier invalide" }, { status: 400 });
      }

      // Tenant de la page d'où part l'envoi (sous-domaine), à défaut celui du compte.
      // Un SUPERADMIN peut déposer pour tous les tenants, les autres uniquement pour le leur.
      const requestedTenant = formData.get("tenant");
      const tenantSlug = typeof requestedTenant === "string" && requestedTenant
          ? requestedTenant
          : session.user.tenantSlug;
      if (!tenantSlug || !canAccessTenantSubdomain(session, tenantSlug)) {
          return NextResponse.json({ error: "Accès refusé à ce tenant" }, { status: 403 });
      }
      const tenant = await prisma.tenant.findUnique({ where: { subdomain: tenantSlug } });
      if (!tenant) {
          return NextResponse.json({ error: "Tenant introuvable" }, { status: 404 });
      }

      // client, clientOdoo et user sont imposés côté serveur : le navigateur ne peut pas les choisir
      metadata.meta = {
          ...(metadata.meta ?? {}),
          client: tenant.subdomain,   // sous-domaine (comme sur Atlas), ex. "wab"
          clientOdoo: tenant.name,    // nom du client (comme sur Odoo)
          user: session.user.email ?? 'unknown',
      };

      // Affranchissement : référence (saisie seulement en reco) et adresse retour AR (tenant, en base),
      // rangées dans postage.affranchissement
      const postage = metadata.productionOptions?.postage;
      if (postage) {
          const isReco = postage.speed?.value === 'reco';
          const source = postage.affranchissement?.reference ?? postage.reference;
          const reference = typeof source === 'string' ? source.trim().slice(0, 100) : '';
          delete postage.reference;
          delete postage.retourAR;
          postage.affranchissement = {
              ...(postage.affranchissement ?? {}),
              reference: isReco ? reference : '',
              retourAR: {
                  nom: tenant.retourNom ?? '',
                  ad1: tenant.retourAd1 ?? '',
                  ad2: tenant.retourAd2 ?? '',
                  cp: tenant.retourCp ?? '',
                  ville: tenant.retourVille ?? '',
              },
          };
      }

      // Create print_item record
      if (tenant) {
          const printItem = await prisma.print_item.create({
              data: {
                  numTraitement: BigInt(metadata.meta?.numTraitement || Date.now()),
                  tenantId: tenant.id,
                  userId: session.user.id,
                  totalPages: metadata.meta?.totalPages || 0,
                  totalRecipients: metadata.productionOptions?.postage?.totalLetters || 0,
                  totalCost: metadata.productionOptions?.postage?.totalCost || null,
                  rawData: metadata,
                  status: 'pending',
              },
          });
          printItemId = printItem.id;
          console.log(`✓ print_item created: ${printItemId} (numTraitement: ${metadata.meta?.numTraitement})`);
      }

      // Définition du dépôt avec uniqueKey si présent
      const depositPrefix = uniqueKey ? `${uniqueKey}_` : "";
      const depositId = SUB_FOLDER
          ? `${depositPrefix}mail_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
          : ""; // si false, déposer à la racine
      const depositDir = SUB_FOLDER ? path.join(DEPOSIT_DIR, depositId) : DEPOSIT_DIR;

      await mkdir(depositDir, { recursive: true, mode: 0o750 });

      // Écriture de chaque PDF sous son ID du JSON (en flux, sans copie complète en mémoire)
      for (const item of pdfFiles) {
          const filename = `${item.id}.pdf`;
          const target = path.join(depositDir, filename);
          await writeAtomic(target, Readable.fromWeb(item.file.stream() as any));
          writtenFiles.push(target);
          console.log(`✓ Dépôt: ${filename}`);
      }

      // Fichier de contrôle optionnel
      if (WRITE_CONTROL_FILE) {
          const controlData = {
              depositId: SUB_FOLDER ? depositId : null,
              timestamp: {
                  iso: new Date().toISOString(),
                  epoch: Date.now(),
              },
              pdfFiles: pdfFiles.map(f => `${f.id}.pdf`),
              metadata: `${depositPrefix}metadata.json`,
              status: "uploaded",
          };
          const controlPath = path.join(depositDir, `${depositPrefix}control.json`);
          await writeAtomic(controlPath, Buffer.from(JSON.stringify(controlData, null, 2)));
          writtenFiles.push(controlPath);
          console.log("✓ control.json créé");
      }

      // metadata.json en dernier : sa présence signale au cron que le dépôt est complet
      const metadataFilename = `${depositPrefix}metadata.json`;
      await writeAtomic(
          path.join(depositDir, metadataFilename),
          Buffer.from(JSON.stringify(metadata, null, 2))
      );

      // Update print_item status to 'sent' on success
      if (printItemId) {
          await prisma.print_item.update({
              where: { id: printItemId },
              data: {
                  status: 'sent',
                  sendAt: new Date(),
              },
          });
          console.log(`✓ print_item updated to sent: ${printItemId}`);
      }

      return NextResponse.json({
          success: true,
          depositId: SUB_FOLDER ? depositId : null,
          files: pdfFiles.map(f => `${f.id}.pdf`),
          printItemId,
      });
  } catch (error: unknown) {
      console.error("Erreur dépôt:", error);

      // Dépôt incomplet : on retire les fichiers déjà écrits pour que le cron ne les prenne pas
      await Promise.all(writtenFiles.map(f => rm(f, { force: true })));

      // Update print_item status to 'failed' on error
      if (printItemId) {
          await prisma.print_item.update({
              where: { id: printItemId },
              data: { status: 'failed' },
          });
      }

      return NextResponse.json({ success: false, error: 'Erreur lors du dépôt' }, { status: 500 });
  }
}

// Endpoint GET pour vérifier la santé de l'API
export async function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'Mail Upload API',
    version: '1.0.0',
  });
}
