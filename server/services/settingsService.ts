import { getDb } from './db.ts';

export interface PlatformSettingsPayload {
  defaultOcrEngine: string;
  workerConcurrency: number;
  confidenceThreshold: number;
  retentionDays: number;
  digestTime: string;
  opsEmail: string;
  disableExternalAi: boolean;
  autoVerifyThreshold: number;
  slaHours: number;
  updatedAt?: string;
  updatedBy?: string;
}

const DEFAULT_SETTINGS: PlatformSettingsPayload = {
  defaultOcrEngine: 'tesseract_local',
  workerConcurrency: 4,
  confidenceThreshold: 95,
  retentionDays: 180,
  digestTime: '08:30',
  opsEmail: 'ops.director@kryptocr.local',
  disableExternalAi: true,
  autoVerifyThreshold: 95,
  slaHours: 48,
};

export function initSettingsTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT 'system'
    );
  `);

  const now = new Date().toISOString();
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value, updated_at, updated_by)
    VALUES (?, ?, ?, 'system')
  `);

  const entries: [string, string][] = [
    ['default_ocr_engine', DEFAULT_SETTINGS.defaultOcrEngine],
    ['worker_concurrency', String(DEFAULT_SETTINGS.workerConcurrency)],
    ['confidence_threshold', String(DEFAULT_SETTINGS.confidenceThreshold)],
    ['retention_days', String(DEFAULT_SETTINGS.retentionDays)],
    ['digest_time', DEFAULT_SETTINGS.digestTime],
    ['ops_email', DEFAULT_SETTINGS.opsEmail],
    ['disable_external_ai', String(DEFAULT_SETTINGS.disableExternalAi)],
    ['auto_verify_threshold', String(DEFAULT_SETTINGS.autoVerifyThreshold)],
    ['sla_hours', String(DEFAULT_SETTINGS.slaHours)],
  ];

  const tx = db.transaction(() => {
    for (const [k, v] of entries) {
      insertStmt.run(k, v, now);
    }
  });
  tx();
}

export function getPlatformSettings(): PlatformSettingsPayload {
  const db = getDb();
  initSettingsTable();

  const rows = db.prepare('SELECT key, value, updated_at, updated_by FROM app_settings').all() as {
    key: string;
    value: string;
    updated_at: string;
    updated_by: string;
  }[];

  const map = new Map<string, string>();
  let latestUpdate = '';
  let updatedBy = 'system';
  for (const r of rows) {
    map.set(r.key, r.value);
    if (!latestUpdate || r.updated_at > latestUpdate) {
      latestUpdate = r.updated_at;
      updatedBy = r.updated_by;
    }
  }

  return {
    defaultOcrEngine: map.get('default_ocr_engine') || DEFAULT_SETTINGS.defaultOcrEngine,
    workerConcurrency: Number(map.get('worker_concurrency')) || DEFAULT_SETTINGS.workerConcurrency,
    confidenceThreshold: Number(map.get('confidence_threshold')) || DEFAULT_SETTINGS.confidenceThreshold,
    retentionDays: Number(map.get('retention_days')) || DEFAULT_SETTINGS.retentionDays,
    digestTime: map.get('digest_time') || DEFAULT_SETTINGS.digestTime,
    opsEmail: map.get('ops_email') || DEFAULT_SETTINGS.opsEmail,
    disableExternalAi: map.get('disable_external_ai') === 'true',
    autoVerifyThreshold: Number(map.get('auto_verify_threshold')) || DEFAULT_SETTINGS.autoVerifyThreshold,
    slaHours: Number(map.get('sla_hours')) || DEFAULT_SETTINGS.slaHours,
    updatedAt: latestUpdate || new Date().toISOString(),
    updatedBy: updatedBy || 'system',
  };
}

export function updatePlatformSettings(
  updates: Partial<PlatformSettingsPayload>,
  by = 'Central Administrator'
): PlatformSettingsPayload {
  const db = getDb();
  initSettingsTable();

  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at, updated_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
  `);

  const tx = db.transaction(() => {
    if (updates.defaultOcrEngine !== undefined) {
      upsert.run('default_ocr_engine', String(updates.defaultOcrEngine), now, by);
    }
    if (updates.workerConcurrency !== undefined) {
      const val = Math.min(8, Math.max(1, Number(updates.workerConcurrency) || 4));
      upsert.run('worker_concurrency', String(val), now, by);
    }
    if (updates.confidenceThreshold !== undefined) {
      const val = Math.min(99, Math.max(70, Number(updates.confidenceThreshold) || 95));
      upsert.run('confidence_threshold', String(val), now, by);
    }
    if (updates.retentionDays !== undefined) {
      const val = Math.min(365, Math.max(30, Number(updates.retentionDays) || 180));
      upsert.run('retention_days', String(val), now, by);
    }
    if (updates.digestTime !== undefined) {
      upsert.run('digest_time', String(updates.digestTime), now, by);
    }
    if (updates.opsEmail !== undefined) {
      upsert.run('ops_email', String(updates.opsEmail), now, by);
    }
    if (updates.disableExternalAi !== undefined) {
      upsert.run('disable_external_ai', String(Boolean(updates.disableExternalAi)), now, by);
    }
    if (updates.autoVerifyThreshold !== undefined) {
      upsert.run('auto_verify_threshold', String(Number(updates.autoVerifyThreshold) || 95), now, by);
    }
    if (updates.slaHours !== undefined) {
      upsert.run('sla_hours', String(Number(updates.slaHours) || 48), now, by);
    }
  });

  tx();
  return getPlatformSettings();
}
