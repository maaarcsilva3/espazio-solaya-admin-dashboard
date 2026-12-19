import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cmsOfferingSchema } from '../src/schemas';
import { slugify } from '../src/services/cms';
import { pool } from '../src/db';
import { getPublicCmsOffering, listPublicCmsOfferings } from '../src/services/cms';

describe('cmsOfferingSchema', () => {
  it('normalizes slug and newline lists', () => {
    const result = cmsOfferingSchema.safeParse({
      slug: 'Function Hall',
      highlights: 'Arched halls\nGardens',
      included_features: ['Parking', ''],
      is_published: true,
    });
    assert.equal(result.success, true);
    if (result.success) {
      assert.equal(result.data.slug, 'function-hall');
      assert.deepEqual(result.data.highlights, ['Arched halls', 'Gardens']);
      assert.deepEqual(result.data.included_features, ['Parking']);
      assert.equal(result.data.is_published, true);
    }
  });

  it('treats punctuation-only slugs as blank so the server can generate one', () => {
    const result = cmsOfferingSchema.safeParse({ slug: '!!!' });
    assert.equal(result.success, true);
    if (result.success) assert.equal(result.data.slug, '');
  });
});

describe('slugify', () => {
  it('builds a lowercase hyphenated slug', () => {
    assert.equal(slugify('Couple Villa'), 'couple-villa');
  });
});

describe('public CMS payload (database)', () => {
  it('omits quantity and hides unpublished rows', async (t) => {
    try {
      const tables = await pool.query<{ exists: boolean }>(
        "SELECT to_regclass('cms_offerings') IS NOT NULL AS exists",
      );
      if (!tables.rows[0]?.exists) {
        t.skip('cms tables missing');
        return;
      }
    } catch {
      t.skip('database unavailable');
      return;
    }

    const published = await listPublicCmsOfferings();
    for (const row of published) {
      assert.equal('quantity' in row, false);
      assert.equal(typeof row.slug, 'string');
      assert.ok(Array.isArray(row.images));
      const detail = await getPublicCmsOffering(row.slug);
      assert.ok(detail);
      assert.equal(detail?.slug, row.slug);
    }

    const drafts = await pool.query<{ slug: string }>(
      'SELECT slug FROM cms_offerings WHERE is_published = FALSE LIMIT 1',
    );
    if (drafts.rows[0]) {
      const hidden = await getPublicCmsOffering(drafts.rows[0].slug);
      assert.equal(hidden, null);
    }
  });
});
