import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createEntityImageService } from '../src/services/entity-image-service.js';

test('customer image replacement and removal persist the URL and clean up managed files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'retail-pos-entity-image-'));
  const uploadPath = join(directory, 'pending.upload');
  const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0x01]);
  await writeFile(uploadPath, imageBytes);
  let imageUrl = null;
  const customerRepository = {
    async findById(id) {
      assert.equal(id, 'customer-id');
      return { imageUrl };
    },
    async update(id, values) {
      assert.equal(id, 'customer-id');
      imageUrl = values.imageUrl;
      return { id, imageUrl };
    }
  };
  const images = createEntityImageService({ customerRepository, uploadsDir: directory });

  try {
    const updated = await images.replaceCustomerImage('customer-id', {
      path: uploadPath,
      mimetype: 'image/jpeg'
    });
    assert.match(updated.imageUrl, /^\/uploads\/erp\/[0-9a-f-]{36}\.jpg$/);
    const savedPath = join(directory, 'erp', updated.imageUrl.slice('/uploads/erp/'.length));
    assert.deepEqual(await readFile(savedPath), imageBytes);

    const removed = await images.removeCustomerImage('customer-id');
    assert.equal(removed.imageUrl, null);
    await assert.rejects(access(savedPath), { code: 'ENOENT' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
