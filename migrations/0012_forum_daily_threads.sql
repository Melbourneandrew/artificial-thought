-- One immutable prompt per published source topic, including queue retries.
CREATE TABLE forum_daily_threads (
    topic_id TEXT PRIMARY KEY NOT NULL,
    forum_post_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- NULL is intentional for pre-thread posts, including unresolved delivery claims.
ALTER TABLE forum_crossposts ADD COLUMN thread_root_id TEXT;
