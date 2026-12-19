import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import type { PoolClient } from 'pg';
import { config } from '../config';
import { query, withTransaction } from '../db';
import { HttpError } from '../http';
import { ensureUploadsDir } from './attachments';

const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);

export interface CmsImage {
  id: number;
  cms_offering_id: number;
  original_name: string;
  stored_name: string;
  mime_type: string;
  size_bytes: number;
  alt_text: string | null;
  sort_order: number;
  is_cover: boolean;
  created_at: string;
}

export interface CmsOfferingRecord {
  id: number;
  offering_id: number;
  slug: string;
  eyebrow: string | null;
  headline: string | null;
  summary: string | null;
  body: string | null;
  highlights: string[];
  included_features: string[];
  sort_order: number;
  is_featured: boolean;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

export interface CmsOfferingInput {
  slug: string;
  eyebrow: string | null;
  headline: string | null;
  summary: string | null;
  body: string | null;
  highlights: string[];
  included_features: string[];
  sort_order?: number;
  is_featured: boolean;
  is_published: boolean;
}

export interface CmsListItem {
  offering_id: number;
  offering_name: string;
  offering_type: string;
  offering_active: boolean;
  cms_id: number | null;
  slug: string | null;
  headline: string | null;
  summary: string | null;
  sort_order: number | null;
  is_featured: boolean;
  is_published: boolean;
  status: 'none' | 'draft' | 'published';
  cover_image_id: number | null;
  image_count: number;
}

export interface CmsOfferingDetail {
  offering: {
    id: number;
    name: string;
    type: string;
    description: string | null;
    capacity: number | null;
    price: number | null;
    price_unit: string | null;
    is_active: boolean;
  };
  cms: CmsOfferingRecord | null;
  images: CmsImage[];
}

export interface PublicCmsImage {
  id: number;
  alt_text: string | null;
  sort_order: number;
  is_cover: boolean;
  url: string;
}

export interface PublicCmsOffering {
  offering_id: number;
  name: string;
  type: string;
  capacity: number | null;
  price: number | null;
  price_unit: string | null;
  slug: string;
  eyebrow: string | null;
  headline: string;
  summary: string | null;
  body: string | null;
  highlights: string[];
  included_features: string[];
  sort_order: number;
  is_featured: boolean;
  cover: PublicCmsImage | null;
  images: PublicCmsImage[];
}

/** Fail fast if the CMS schema was never applied. */
export async function ensureCmsSchema() {
  const [{ offerings, images }] = await query<{ offerings: boolean; images: boolean }>(
    `SELECT to_regclass('cms_offerings') IS NOT NULL AS offerings,
            to_regclass('cms_offering_images') IS NOT NULL AS images`,
  );
  if (!offerings || !images) {
    throw new Error(
      'The CMS tables are missing. Apply database/migrations/004_cms.sql (or init/07_cms.sql on a new volume) first.',
    );
  }
}

export function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 160);
  return slug || 'offering';
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return [];
}

function mapCms(row: CmsOfferingRecord): CmsOfferingRecord {
  return {
    ...row,
    highlights: asStringArray(row.highlights),
    included_features: asStringArray(row.included_features),
  };
}

function mediaUrl(imageId: number) {
  return `/api/public/cms/media/${imageId}`;
}

function mapPublicImage(row: { id: number; alt_text: string | null; sort_order: number; is_cover: boolean }): PublicCmsImage {
  return {
    id: row.id,
    alt_text: row.alt_text,
    sort_order: row.sort_order,
    is_cover: row.is_cover,
    url: mediaUrl(row.id),
  };
}

function safeOriginalName(name: string) {
  const base = path.basename(name).replace(/[^\w.\- ()[\]]+/g, '_').slice(0, 200);
  return base || 'file';
}

function extensionFor(mime: string, original: string) {
  const fromName = path.extname(original).toLowerCase();
  if (fromName && fromName.length <= 8) return fromName;
  if (mime === 'image/png') return '.png';
  if (mime === 'image/jpeg') return '.jpg';
  if (mime === 'image/webp') return '.webp';
  return '';
}

export function cmsImagePath(storedName: string) {
  const resolved = path.resolve(config.uploadsDir, storedName);
  if (!resolved.startsWith(path.resolve(config.uploadsDir) + path.sep)) {
    throw new HttpError(400, 'Invalid image path.');
  }
  return resolved;
}

async function offeringOrThrow(offeringId: number, client?: PoolClient) {
  const run = client
    ? async () => {
        const { rows } = await client.query<{
          id: number;
          name: string;
          type: string;
          description: string | null;
          capacity: number | null;
          price: number | null;
          price_unit: string | null;
          is_active: boolean;
        }>(
          `SELECT id, name, type::text AS type, description, capacity, price, price_unit, is_active
             FROM offerings WHERE id = $1`,
          [offeringId],
        );
        return rows[0] ?? null;
      }
    : async () => {
        const [row] = await query<{
          id: number;
          name: string;
          type: string;
          description: string | null;
          capacity: number | null;
          price: number | null;
          price_unit: string | null;
          is_active: boolean;
        }>(
          `SELECT id, name, type::text AS type, description, capacity, price, price_unit, is_active
             FROM offerings WHERE id = $1`,
          [offeringId],
        );
        return row ?? null;
      };
  const offering = await run();
  if (!offering) throw new HttpError(404, 'Offering not found.');
  return offering;
}

async function uniqueSlug(desired: string, excludeCmsId: number | null, client: PoolClient) {
  const base = slugify(desired);
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`.slice(0, 160);
    const { rows } = await client.query<{ id: number }>(
      `SELECT id FROM cms_offerings WHERE lower(slug) = lower($1) AND ($2::int IS NULL OR id <> $2)`,
      [candidate, excludeCmsId],
    );
    if (!rows.length) return candidate;
  }
  throw new HttpError(409, 'Could not create a unique slug for this offering.');
}

async function assertSlugAvailable(slug: string, excludeCmsId: number | null, client: PoolClient) {
  const { rows } = await client.query<{ id: number }>(
    `SELECT id FROM cms_offerings WHERE lower(slug) = lower($1) AND ($2::int IS NULL OR id <> $2)`,
    [slug, excludeCmsId],
  );
  if (rows.length) throw new HttpError(409, 'That slug is already used by another offering.');
}

async function listImages(cmsOfferingId: number, client?: PoolClient): Promise<CmsImage[]> {
  const sql = `SELECT id, cms_offering_id, original_name, stored_name, mime_type, size_bytes, alt_text,
                      sort_order, is_cover,
                      to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
                 FROM cms_offering_images
                WHERE cms_offering_id = $1
                ORDER BY sort_order, id`;
  if (client) {
    const { rows } = await client.query<CmsImage>(sql, [cmsOfferingId]);
    return rows;
  }
  return query<CmsImage>(sql, [cmsOfferingId]);
}

async function getCmsByOfferingId(offeringId: number, client?: PoolClient) {
  const sql = `SELECT id, offering_id, slug, eyebrow, headline, summary, body, highlights, included_features,
                      sort_order, is_featured, is_published,
                      to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
                      to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at
                 FROM cms_offerings WHERE offering_id = $1`;
  const row = client
    ? (await client.query<CmsOfferingRecord>(sql, [offeringId])).rows[0]
    : (await query<CmsOfferingRecord>(sql, [offeringId]))[0];
  return row ? mapCms(row) : null;
}

export async function listCmsOfferings(): Promise<CmsListItem[]> {
  const rows = await query<{
    offering_id: number;
    offering_name: string;
    offering_type: string;
    offering_active: boolean;
    cms_id: number | null;
    slug: string | null;
    headline: string | null;
    summary: string | null;
    sort_order: number | null;
    is_featured: boolean | null;
    is_published: boolean | null;
    cover_image_id: number | null;
    image_count: number;
  }>(
    `SELECT o.id AS offering_id, o.name AS offering_name, o.type::text AS offering_type, o.is_active AS offering_active,
            c.id AS cms_id, c.slug, c.headline, c.summary, c.sort_order, c.is_featured, c.is_published,
            (SELECT i.id FROM cms_offering_images i
              WHERE i.cms_offering_id = c.id
              ORDER BY i.is_cover DESC, i.sort_order, i.id LIMIT 1) AS cover_image_id,
            (SELECT COUNT(*)::int FROM cms_offering_images i WHERE i.cms_offering_id = c.id) AS image_count
       FROM offerings o
       LEFT JOIN cms_offerings c ON c.offering_id = o.id
      ORDER BY COALESCE(c.sort_order, 9999), o.type, o.name`,
  );
  return rows.map((row) => ({
    offering_id: row.offering_id,
    offering_name: row.offering_name,
    offering_type: row.offering_type,
    offering_active: row.offering_active,
    cms_id: row.cms_id,
    slug: row.slug,
    headline: row.headline,
    summary: row.summary,
    sort_order: row.sort_order,
    is_featured: Boolean(row.is_featured),
    is_published: Boolean(row.is_published),
    status: !row.cms_id ? 'none' : row.is_published ? 'published' : 'draft',
    cover_image_id: row.cover_image_id,
    image_count: row.image_count,
  }));
}

export async function getCmsOfferingDetail(offeringId: number): Promise<CmsOfferingDetail> {
  const offering = await offeringOrThrow(offeringId);
  const cms = await getCmsByOfferingId(offeringId);
  const images = cms ? await listImages(cms.id) : [];
  return { offering, cms, images };
}

async function ensureCmsRow(client: PoolClient, offeringId: number, offeringName: string) {
  const existing = await getCmsByOfferingId(offeringId, client);
  if (existing) return existing;
  const slug = await uniqueSlug(offeringName, null, client);
  const { rows: maxRows } = await client.query<{ next: number }>(
    'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM cms_offerings',
  );
  const { rows } = await client.query<CmsOfferingRecord>(
    `INSERT INTO cms_offerings (offering_id, slug, headline, sort_order)
     VALUES ($1, $2, $3, $4)
     RETURNING id, offering_id, slug, eyebrow, headline, summary, body, highlights, included_features,
               sort_order, is_featured, is_published,
               to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
               to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`,
    [offeringId, slug, offeringName, maxRows[0]?.next ?? 1],
  );
  return mapCms(rows[0]);
}

export async function upsertCmsOffering(offeringId: number, input: CmsOfferingInput) {
  await withTransaction(async (client) => {
    const offering = await offeringOrThrow(offeringId, client);
    const current = await ensureCmsRow(client, offeringId, offering.name);
    const slug = input.slug ? slugify(input.slug) : current.slug || (await uniqueSlug(offering.name, current.id, client));
    await assertSlugAvailable(slug, current.id, client);
    const sortOrder = input.sort_order ?? current.sort_order;
    await client.query(
      `UPDATE cms_offerings SET
         slug = $2, eyebrow = $3, headline = $4, summary = $5, body = $6,
         highlights = $7, included_features = $8, sort_order = $9,
         is_featured = $10, is_published = $11
       WHERE id = $1`,
      [
        current.id,
        slug,
        input.eyebrow,
        input.headline,
        input.summary,
        input.body,
        input.highlights,
        input.included_features,
        sortOrder,
        input.is_featured,
        input.is_published,
      ],
    );
  });
  return getCmsOfferingDetail(offeringId);
}

export async function reorderCmsOfferings(offeringIds: number[]) {
  await withTransaction(async (client) => {
    let order = 1;
    for (const offeringId of offeringIds) {
      await offeringOrThrow(offeringId, client);
      const cms = await getCmsByOfferingId(offeringId, client);
      if (!cms) continue;
      await client.query('UPDATE cms_offerings SET sort_order = $2 WHERE id = $1', [cms.id, order]);
      order += 1;
    }
  });
  return listCmsOfferings();
}

export async function addCmsImage(
  offeringId: number,
  file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  altText: string | null,
) {
  if (!IMAGE_MIME.has(file.mimetype)) {
    throw new HttpError(400, 'Only PNG, JPG, and WEBP images are allowed.');
  }
  if (file.size <= 0 || file.size > config.uploadMaxBytes) {
    throw new HttpError(400, `File must be between 1 byte and ${Math.round(config.uploadMaxBytes / (1024 * 1024))} MB.`);
  }

  ensureUploadsDir();
  const original = safeOriginalName(file.originalname);
  const stored = `cms-${randomUUID()}${extensionFor(file.mimetype, original)}`;
  const dest = cmsImagePath(stored);

  await withTransaction(async (client) => {
    const offering = await offeringOrThrow(offeringId, client);
    const cms = await ensureCmsRow(client, offeringId, offering.name);
    const { rows: orderRows } = await client.query<{ next: number }>(
      'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM cms_offering_images WHERE cms_offering_id = $1',
      [cms.id],
    );
    const { rows: coverRows } = await client.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM cms_offering_images WHERE cms_offering_id = $1 AND is_cover',
      [cms.id],
    );
    fs.writeFileSync(dest, file.buffer);
    try {
      await client.query(
        `INSERT INTO cms_offering_images
           (cms_offering_id, original_name, stored_name, mime_type, size_bytes, alt_text, sort_order, is_cover)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          cms.id,
          original,
          stored,
          file.mimetype,
          file.size,
          altText,
          orderRows[0]?.next ?? 1,
          (coverRows[0]?.n ?? 0) === 0,
        ],
      );
    } catch (err) {
      try {
        fs.unlinkSync(dest);
      } catch {
        /* ignore */
      }
      throw err;
    }
  });
  return getCmsOfferingDetail(offeringId);
}

export async function updateCmsImage(
  offeringId: number,
  imageId: number,
  input: { alt_text?: string | null; is_cover?: boolean; sort_order?: number },
) {
  await withTransaction(async (client) => {
    const cms = await getCmsByOfferingId(offeringId, client);
    if (!cms) throw new HttpError(404, 'CMS content not found.');
    const { rows } = await client.query<CmsImage>(
      `SELECT id, cms_offering_id, original_name, stored_name, mime_type, size_bytes, alt_text, sort_order, is_cover, created_at
         FROM cms_offering_images WHERE id = $1 AND cms_offering_id = $2 FOR UPDATE`,
      [imageId, cms.id],
    );
    const current = rows[0];
    if (!current) throw new HttpError(404, 'Image not found.');
    if (input.is_cover) {
      await client.query('UPDATE cms_offering_images SET is_cover = FALSE WHERE cms_offering_id = $1', [cms.id]);
    }
    await client.query(
      `UPDATE cms_offering_images SET
         alt_text = $3,
         is_cover = $4,
         sort_order = $5
       WHERE id = $1 AND cms_offering_id = $2`,
      [
        imageId,
        cms.id,
        input.alt_text !== undefined ? input.alt_text : current.alt_text,
        input.is_cover !== undefined ? input.is_cover : current.is_cover,
        input.sort_order ?? current.sort_order,
      ],
    );
  });
  return getCmsOfferingDetail(offeringId);
}

export async function deleteCmsImage(offeringId: number, imageId: number) {
  let storedName: string | null = null;
  await withTransaction(async (client) => {
    const cms = await getCmsByOfferingId(offeringId, client);
    if (!cms) throw new HttpError(404, 'CMS content not found.');
    const { rows } = await client.query<{ stored_name: string; is_cover: boolean }>(
      `DELETE FROM cms_offering_images WHERE id = $1 AND cms_offering_id = $2
       RETURNING stored_name, is_cover`,
      [imageId, cms.id],
    );
    if (!rows[0]) throw new HttpError(404, 'Image not found.');
    storedName = rows[0].stored_name;
    if (rows[0].is_cover) {
      await client.query(
        `UPDATE cms_offering_images SET is_cover = TRUE
          WHERE id = (
            SELECT id FROM cms_offering_images
             WHERE cms_offering_id = $1
             ORDER BY sort_order, id
             LIMIT 1
          )`,
        [cms.id],
      );
    }
  });
  if (storedName) {
    try {
      fs.unlinkSync(cmsImagePath(storedName));
    } catch {
      /* file may already be gone */
    }
  }
  return getCmsOfferingDetail(offeringId);
}

export async function getAdminCmsImage(offeringId: number, imageId: number) {
  const cms = await getCmsByOfferingId(offeringId);
  if (!cms) return null;
  const [row] = await query<CmsImage>(
    `SELECT id, cms_offering_id, original_name, stored_name, mime_type, size_bytes, alt_text, sort_order, is_cover,
            to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
       FROM cms_offering_images WHERE id = $1 AND cms_offering_id = $2`,
    [imageId, cms.id],
  );
  return row ?? null;
}

export async function cmsStoredNamesForOffering(offeringId: number) {
  const cms = await getCmsByOfferingId(offeringId);
  if (!cms) return [] as string[];
  const images = await listImages(cms.id);
  return images.map((image) => image.stored_name);
}

export function removeCmsImageFiles(storedNames: string[]) {
  for (const storedName of storedNames) {
    try {
      fs.unlinkSync(cmsImagePath(storedName));
    } catch {
      /* ignore */
    }
  }
}

async function publicImagesFor(cmsIds: number[]) {
  if (!cmsIds.length) return new Map<number, PublicCmsImage[]>();
  const rows = await query<{
    id: number;
    cms_offering_id: number;
    alt_text: string | null;
    sort_order: number;
    is_cover: boolean;
  }>(
    `SELECT id, cms_offering_id, alt_text, sort_order, is_cover
       FROM cms_offering_images
      WHERE cms_offering_id = ANY($1::int[])
      ORDER BY sort_order, id`,
    [cmsIds],
  );
  const map = new Map<number, PublicCmsImage[]>();
  for (const row of rows) {
    const list = map.get(row.cms_offering_id) ?? [];
    list.push(mapPublicImage(row));
    map.set(row.cms_offering_id, list);
  }
  return map;
}

function toPublicOffering(
  row: {
    cms_id: number;
    offering_id: number;
    name: string;
    type: string;
    capacity: number | null;
    price: number | null;
    price_unit: string | null;
    slug: string;
    eyebrow: string | null;
    headline: string | null;
    summary: string | null;
    body: string | null;
    highlights: string[];
    included_features: string[];
    sort_order: number;
    is_featured: boolean;
  },
  images: PublicCmsImage[],
): PublicCmsOffering {
  const cover = images.find((image) => image.is_cover) ?? images[0] ?? null;
  return {
    offering_id: row.offering_id,
    name: row.name,
    type: row.type,
    capacity: row.capacity,
    price: row.price,
    price_unit: row.price_unit,
    slug: row.slug,
    eyebrow: row.eyebrow,
    headline: row.headline?.trim() || row.name,
    summary: row.summary,
    body: row.body,
    highlights: asStringArray(row.highlights),
    included_features: asStringArray(row.included_features),
    sort_order: row.sort_order,
    is_featured: row.is_featured,
    cover,
    images,
  };
}

const PUBLIC_SELECT = `
  c.id AS cms_id, o.id AS offering_id, o.name, o.type::text AS type, o.capacity, o.price, o.price_unit,
  c.slug, c.eyebrow, c.headline, c.summary, c.body, c.highlights, c.included_features,
  c.sort_order, c.is_featured
`;

export async function listPublicCmsOfferings(): Promise<PublicCmsOffering[]> {
  const rows = await query<{
    cms_id: number;
    offering_id: number;
    name: string;
    type: string;
    capacity: number | null;
    price: number | null;
    price_unit: string | null;
    slug: string;
    eyebrow: string | null;
    headline: string | null;
    summary: string | null;
    body: string | null;
    highlights: string[];
    included_features: string[];
    sort_order: number;
    is_featured: boolean;
  }>(
    `SELECT ${PUBLIC_SELECT}
       FROM cms_offerings c
       JOIN offerings o ON o.id = c.offering_id
      WHERE c.is_published = TRUE AND o.is_active = TRUE
      ORDER BY c.sort_order, o.name`,
  );
  const images = await publicImagesFor(rows.map((row) => row.cms_id));
  return rows.map((row) => toPublicOffering(row, images.get(row.cms_id) ?? []));
}

export async function getPublicCmsOffering(slug: string): Promise<PublicCmsOffering | null> {
  const [row] = await query<{
    cms_id: number;
    offering_id: number;
    name: string;
    type: string;
    capacity: number | null;
    price: number | null;
    price_unit: string | null;
    slug: string;
    eyebrow: string | null;
    headline: string | null;
    summary: string | null;
    body: string | null;
    highlights: string[];
    included_features: string[];
    sort_order: number;
    is_featured: boolean;
  }>(
    `SELECT ${PUBLIC_SELECT}
       FROM cms_offerings c
       JOIN offerings o ON o.id = c.offering_id
      WHERE lower(c.slug) = lower($1) AND c.is_published = TRUE AND o.is_active = TRUE`,
    [slug],
  );
  if (!row) return null;
  const images = await publicImagesFor([row.cms_id]);
  return toPublicOffering(row, images.get(row.cms_id) ?? []);
}

export async function getPublicCmsMedia(imageId: number) {
  const [row] = await query<{ stored_name: string; mime_type: string }>(
    `SELECT i.stored_name, i.mime_type
       FROM cms_offering_images i
       JOIN cms_offerings c ON c.id = i.cms_offering_id
       JOIN offerings o ON o.id = c.offering_id
      WHERE i.id = $1 AND c.is_published = TRUE AND o.is_active = TRUE`,
    [imageId],
  );
  return row ?? null;
}
