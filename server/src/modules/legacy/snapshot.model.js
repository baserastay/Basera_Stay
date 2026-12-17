// Backup of the whole site content, taken automatically before every full save (newest 20 are kept).
// PostgreSQL table "content_snapshots"; seq breaks ties between backups made in the same millisecond.
import { query, newId, isId } from '../../config/db.js'

export const snapshotRepository = {
  latest: async () => (await query('SELECT * FROM content_snapshots ORDER BY "createdAt" DESC, seq DESC LIMIT 1')).rows[0] ?? null,
  create: ({ version, properties, trash, content }) =>
    query('INSERT INTO content_snapshots (id, version, properties, trash, content) VALUES ($1, $2, $3, $4, $5)', [newId(), version, properties, trash, JSON.stringify(content)]),
  // keep only the newest `keep` backups
  prune: keep => query(`DELETE FROM content_snapshots WHERE id IN (SELECT id FROM content_snapshots ORDER BY "createdAt" DESC, seq DESC OFFSET $1)`, [keep]),
  listMeta: async () => (await query('SELECT id, "createdAt", version, properties, trash FROM content_snapshots ORDER BY "createdAt" DESC, seq DESC')).rows,
  // every backup as text: used to know which photos a backup still needs
  allContentText: async () => (await query('SELECT content::text AS c FROM content_snapshots')).rows.map(r => r.c).join('\n'),
  findById: async id => (isId(id) ? (await query('SELECT * FROM content_snapshots WHERE id = $1', [id])).rows[0] ?? null : null),
}
