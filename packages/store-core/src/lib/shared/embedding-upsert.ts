// Params: $1 product id, $2 content, $3 content hash, $4 vector literal, $5 tenant id (NULL = platform), $6 model.
// Rows embedded before tenant ids (#489) carry tenant_id NULL, which the tenant key never matches, and older DBs
// still hold the (source_table, source_id) key, so a plain upsert fails on them for ever. Claim that row instead.
export const PRODUCT_EMBEDDING_UPSERT_SQL = `
  WITH claimed AS (
    UPDATE embeddings e
       SET tenant_id = $5::uuid, content = $2, content_hash = $3, embedding = $4::vector,
           embedding_model = $6, updated_at = NOW()
     WHERE e.id = (
       SELECT id FROM embeddings
        WHERE source_table = 'products' AND source_id = $1
          AND (tenant_id IS NOT DISTINCT FROM $5::uuid OR tenant_id IS NULL)
        ORDER BY tenant_id IS NULL
        LIMIT 1)
    RETURNING e.id
  )
  INSERT INTO embeddings (tenant_id, source_table, source_id, content, content_hash, embedding, embedding_model, updated_at)
  SELECT $5::uuid, 'products', $1, $2, $3, $4::vector, $6, NOW()
   WHERE NOT EXISTS (SELECT 1 FROM claimed)
  ON CONFLICT (tenant_id, source_table, source_id)
  DO UPDATE SET content = EXCLUDED.content, content_hash = EXCLUDED.content_hash,
                embedding = EXCLUDED.embedding, embedding_model = EXCLUDED.embedding_model, updated_at = NOW()`
