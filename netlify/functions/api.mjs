// Netlify Function die alle /api/* verzoeken afhandelt en data in Netlify Blobs bewaart.
import { getStore } from '@netlify/blobs';
import { handle } from '../../lib/core.mjs';

function blobStore() {
  const s = getStore({ name: 'kerstboom', consistency: 'strong' });
  return {
    get: (key) => s.get(key, { type: 'json' }),
    set: (key, value) => s.setJSON(key, value),
    delete: (key) => s.delete(key),
    list: async (prefix) => (await s.list({ prefix })).blobs.map((b) => b.key),
  };
}

export default async (req) => handle(req, blobStore(), process.env);

export const config = { path: '/api/*' };
