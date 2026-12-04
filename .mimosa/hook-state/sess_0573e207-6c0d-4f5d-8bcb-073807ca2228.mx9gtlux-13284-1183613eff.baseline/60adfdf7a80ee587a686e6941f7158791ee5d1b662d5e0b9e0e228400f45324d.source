import type { Migration } from "../migrations.js";

export const migration: Migration = {
  id: 34,
  name: "session-input-pause-requests",
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS session_input_pause_requests (
        workspace_id TEXT NOT NULL,
        input_id TEXT NOT NULL,
        requested_at TEXT NOT NULL,
        acknowledged_at TEXT,
        PRIMARY KEY (workspace_id, input_id)
      );
    `);
  },
};
