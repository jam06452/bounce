CREATE TABLE box_earn_receipts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  box_id INTEGER NOT NULL REFERENCES box_awards(id) ON DELETE CASCADE,
  threshold INTEGER NOT NULL,
  upgraded INTEGER NOT NULL,
  PRIMARY KEY (user_id, request_id)
);
