CREATE TABLE support_knowledge_articles (
  id uuid PRIMARY KEY,
  title varchar(180) NOT NULL,
  summary varchar(500) NOT NULL DEFAULT '',
  content text NOT NULL,
  category varchar(80) NOT NULL,
  tags text[] NOT NULL DEFAULT '{}',
  status varchar(12) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  author_id uuid NULL REFERENCES users(id) ON DELETE SET NULL,
  published_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_knowledge_articles_status_published_idx
  ON support_knowledge_articles (published_at DESC, updated_at DESC)
  WHERE status = 'published';
CREATE INDEX support_knowledge_articles_category_idx
  ON support_knowledge_articles (category, status);
CREATE INDEX support_knowledge_articles_tags_idx
  ON support_knowledge_articles USING gin (tags);

ALTER TABLE support_tickets
  ADD COLUMN article_id uuid NULL REFERENCES support_knowledge_articles(id) ON DELETE SET NULL;
CREATE INDEX support_tickets_article_idx ON support_tickets (article_id);
