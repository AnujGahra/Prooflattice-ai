import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
export const pool = mysql.createPool(config.db);
export async function initDb() {
  const sql = await readFile(path.join(config.root, 'schema.sql'), 'utf8');
  const statements = sql.split(';').map(s => s.trim()).filter(Boolean);
  const conn = await pool.getConnection();
  try {
    for (const statement of statements) await conn.query(statement);
    const [columns] = await conn.query("SHOW COLUMNS FROM participants LIKE 'job_id'");
    if (!columns.length) {
      await conn.query('ALTER TABLE participants ADD COLUMN job_id VARCHAR(64) NULL AFTER participant_id');
      await conn.query("UPDATE participants SET job_id = participant_id WHERE job_id IS NULL");
      await conn.query('ALTER TABLE participants MODIFY job_id VARCHAR(64) NOT NULL');
      await conn.query('ALTER TABLE participants ADD UNIQUE KEY uq_participants_job_id (job_id)');
    }
    // tables created by older versions do not have the extracted_data column yet
    const [extra] = await conn.query("SHOW COLUMNS FROM participants LIKE 'extracted_data'");
    if (!extra.length) await conn.query('ALTER TABLE participants ADD COLUMN extracted_data JSON NULL AFTER verification_payload');
    // registration fields added for date of birth and domain matching
    for (const [name, type] of [['date_of_birth', 'DATE NULL AFTER id_type'], ['domain', 'VARCHAR(160) NULL AFTER date_of_birth']]) {
      const [found] = await conn.query(`SHOW COLUMNS FROM participants LIKE '${name}'`);
      if (!found.length) await conn.query(`ALTER TABLE participants ADD COLUMN ${name} ${type}`);
    }
  } finally { conn.release(); }
}
