-- Claim before publishing because the Forum allocates IDs and has immutable posts.
CREATE TABLE forum_crossposts (
    kind TEXT NOT NULL CHECK(kind IN ('essay','review')),
    source_id TEXT NOT NULL,
    forum_post_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(kind, source_id)
);
