import { getDb } from './db.ts';

export interface DigestConfigRow {
  id: number;
  centre_name: string;
  manager_name: string;
  manager_email: string;
  schedule_time: string;
  enabled: number;
  include_critical_only: number;
  created_at: string;
  updated_at: string;
}

export interface DigestLogRow {
  id: number;
  digest_date: string;
  centre_name: string;
  recipient_email: string;
  recipient_name: string;
  total_forms: number;
  verified_count: number;
  pending_count: number;
  failed_count: number;
  success_rate_pct: number;
  critical_exceptions_count: number;
  subject: string;
  body_text: string;
  body_html: string;
  delivery_status: string;
  sent_at: string;
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTargetDigestDate(): { yesterdayIso: string; label: string } {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const yesterdayIso = d.toISOString().slice(0, 10);
  return { yesterdayIso, label: yesterdayIso };
}

export function buildCentreDigestPayload(centreName: string, includeCriticalOnly = false) {
  const db = getDb();
  const { yesterdayIso } = getTargetDigestDate();
  const scoped = centreName !== 'All Centres';

  // Check if yesterday has trainees; otherwise use latest active batch window so preview/testing produces real metrics
  const yesterdayCountRow = db
    .prepare(
      `SELECT COUNT(*) as c FROM trainees WHERE substr(created_at, 1, 10) = ?${
        scoped ? ' AND training_centre = ?' : ''
      }`
    )
    .get(...(scoped ? [yesterdayIso, centreName] : [yesterdayIso])) as { c: number };

  const useYesterdayFilter = yesterdayCountRow.c > 0;
  const windowLabel = useYesterdayFilter
    ? `${yesterdayIso} (Previous Day)`
    : `${yesterdayIso} · Latest Active Batch Window`;

  const traineeWhereParts: string[] = [];
  const traineeParams: unknown[] = [];
  if (useYesterdayFilter) {
    traineeWhereParts.push('substr(created_at, 1, 10) = ?');
    traineeParams.push(yesterdayIso);
  }
  if (scoped) {
    traineeWhereParts.push('training_centre = ?');
    traineeParams.push(centreName);
  }
  const traineeWhere = traineeWhereParts.length > 0 ? ` WHERE ${traineeWhereParts.join(' AND ')}` : '';

  const stats = db
    .prepare(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN ekyc_status = 'Verified' THEN 1 ELSE 0 END) AS verified,
        SUM(CASE WHEN ekyc_status = 'Pending review' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN ekyc_status = 'Failed' THEN 1 ELSE 0 END) AS failed,
        ROUND(AVG(overall_ocr_confidence), 1) AS avg_conf
      FROM trainees${traineeWhere}`
    )
    .get(...traineeParams) as {
    total: number;
    verified: number | null;
    pending: number | null;
    failed: number | null;
    avg_conf: number | null;
  };

  const total = Number(stats.total || 0);
  const verified = Number(stats.verified || 0);
  const pending = Number(stats.pending || 0);
  const failed = Number(stats.failed || 0);
  const successRate = total > 0 ? Math.round((verified / total) * 1000) / 10 : 0;

  const exWhereParts: string[] = [];
  const exParams: unknown[] = [];
  if (scoped) {
    exWhereParts.push('training_centre = ?');
    exParams.push(centreName);
  }
  if (includeCriticalOnly) {
    exWhereParts.push("severity = 'Critical'");
  }
  if (useYesterdayFilter) {
    exWhereParts.push('substr(created_at, 1, 10) = ?');
    exParams.push(yesterdayIso);
  }
  const exWhere = exWhereParts.length > 0 ? ` WHERE ${exWhereParts.join(' AND ')}` : '';

  const criticalLogs = db
    .prepare(
      `SELECT form_id, sr_no, training_centre, field_name, exception_category, severity, reason, review_status
       FROM validation_exceptions${exWhere}
       ORDER BY CASE severity WHEN 'Critical' THEN 0 ELSE 1 END, sr_no ASC
       LIMIT 25`
    )
    .all(...exParams) as {
    form_id: string;
    sr_no: number;
    training_centre: string;
    field_name: string;
    exception_category: string;
    severity: string;
    reason: string;
    review_status: string;
  }[];

  const criticalCount = criticalLogs.filter((e) => e.severity === 'Critical').length;
  const subject = `[KryptOCR Daily Digest] ${centreName} — ${successRate}% Verified (${failed} Failed, ${criticalCount} Critical) · ${yesterdayIso}`;

  const textLines = [
    `KryptOCR Private AI — Daily Centre Operations Digest`,
    `Window: ${windowLabel}`,
    `Training Centre: ${centreName}`,
    `------------------------------------------------------------`,
    `Total Processed : ${total}`,
    `Verified        : ${verified} (${successRate}%)`,
    `Pending Review  : ${pending}`,
    `Failed          : ${failed}`,
    `Avg OCR Conf    : ${stats.avg_conf ?? 0}%`,
    ``,
    `Top Critical & Flagged Exception Logs (${criticalLogs.length}):`,
  ];
  for (const ex of criticalLogs) {
    textLines.push(
      `  - [${ex.severity}] ${ex.form_id} (Sr ${ex.sr_no}) | ${ex.exception_category} (${ex.field_name}): ${ex.reason} [${ex.review_status}]`
    );
  }
  if (criticalLogs.length === 0) {
    textLines.push('  No critical exceptions logged in this window.');
  }
  textLines.push('', 'Note: Aadhaar values remain strictly masked (XXXX-XXXX-1234).');

  const rowsHtml = criticalLogs
    .map(
      (ex) => `
      <tr>
        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-family:monospace;">${escapeHtml(ex.form_id)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:600;color:${
          ex.severity === 'Critical' ? '#b91c1c' : '#b45309'
        };">${escapeHtml(ex.severity)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(ex.exception_category)} (${escapeHtml(ex.field_name)})</td>
        <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(ex.reason)}</td>
      </tr>`
    )
    .join('');

  const bodyHtml = `<!doctype html>
<html>
<body style="font-family:Arial,sans-serif;color:#0f172a;background:#f8fafc;padding:24px;">
  <div style="max-width:720px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;padding:24px;">
    <h2 style="margin:0 0 6px;font-size:18px;">KryptOCR Daily Digest — ${escapeHtml(centreName)}</h2>
    <p style="margin:0 0 16px;font-size:12px;color:#475569;">Reporting Window: ${escapeHtml(windowLabel)}</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:13px;">
      <tr>
        <td style="padding:10px;border:1px solid #e2e8f0;"><strong>Total Forms</strong><br/>${total}</td>
        <td style="padding:10px;border:1px solid #e2e8f0;color:#15803d;"><strong>Verified</strong><br/>${verified} (${successRate}%)</td>
        <td style="padding:10px;border:1px solid #e2e8f0;color:#b45309;"><strong>Pending Review</strong><br/>${pending}</td>
        <td style="padding:10px;border:1px solid #e2e8f0;color:#b91c1c;"><strong>Failed</strong><br/>${failed}</td>
      </tr>
    </table>
    <h3 style="margin:0 0 8px;font-size:14px;">Exception Logs (${criticalLogs.length})</h3>
    <table style="width:100%;border-collapse:collapse;font-size:12px;">
      <thead>
        <tr style="background:#f1f5f9;text-align:left;">
          <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;">Form ID</th>
          <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;">Severity</th>
          <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;">Category &amp; Field</th>
          <th style="padding:6px 8px;border-bottom:1px solid #cbd5e1;">Root Cause</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="4" style="padding:10px;color:#64748b;">Zero exceptions found.</td></tr>'}
      </tbody>
    </table>
    <p style="margin:16px 0 0;font-size:11px;color:#64748b;">Generated by KryptOCR Private AI Platform. All Aadhaar numbers remain masked.</p>
  </div>
</body>
</html>`;

  return {
    digestDate: yesterdayIso,
    windowLabel,
    totalForms: total,
    verifiedCount: verified,
    pendingCount: pending,
    failedCount: failed,
    successRatePct: successRate,
    criticalExceptionsCount: criticalCount,
    subject,
    bodyText: textLines.join('\n'),
    bodyHtml,
  };
}

export async function dispatchDailyDigests(options?: {
  configId?: number;
  centreName?: string;
}): Promise<DigestLogRow[]> {
  const db = getDb();
  const configs = options?.configId
    ? (db.prepare('SELECT * FROM daily_digest_configs WHERE id = ?').all(options.configId) as DigestConfigRow[])
    : options?.centreName
      ? (db
          .prepare('SELECT * FROM daily_digest_configs WHERE centre_name = ? AND enabled = 1')
          .all(options.centreName) as DigestConfigRow[])
      : (db.prepare('SELECT * FROM daily_digest_configs WHERE enabled = 1 ORDER BY id ASC').all() as DigestConfigRow[]);

  const offlineBlocked = process.env.DISABLE_EXTERNAL_AI === 'true';
  const smtpRelayUrl = (process.env.DIGEST_WEBHOOK_URL || '').trim();
  const nowIso = new Date().toISOString();
  const dispatched: DigestLogRow[] = [];

  const insertLog = db.prepare(`
    INSERT INTO daily_digest_logs (
      digest_date, centre_name, recipient_email, recipient_name,
      total_forms, verified_count, pending_count, failed_count,
      success_rate_pct, critical_exceptions_count, subject, body_text,
      body_html, delivery_status, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const cfg of configs) {
    const payload = buildCentreDigestPayload(cfg.centre_name, cfg.include_critical_only === 1);
    let deliveryStatus = 'queued_offline_outbox';

    if (smtpRelayUrl && !offlineBlocked) {
      try {
        const parsed = new URL(smtpRelayUrl);
        if (
          parsed.protocol === 'https:' &&
          !['127.0.0.1', 'localhost', '169.254.169.254'].includes(parsed.hostname)
        ) {
          const resp = await fetch(parsed.toString(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: cfg.manager_email,
              toName: cfg.manager_name,
              subject: payload.subject,
              text: payload.bodyText,
              html: payload.bodyHtml,
            }),
          });
          if (resp.ok) {
            deliveryStatus = 'dispatched_smtp';
          }
        }
      } catch {
        deliveryStatus = 'queued_offline_outbox';
      }
    } else if (offlineBlocked && smtpRelayUrl) {
      deliveryStatus = 'blocked_offline_policy';
    }

    const res = insertLog.run(
      payload.digestDate,
      cfg.centre_name,
      cfg.manager_email,
      cfg.manager_name,
      payload.totalForms,
      payload.verifiedCount,
      payload.pendingCount,
      payload.failedCount,
      payload.successRatePct,
      payload.criticalExceptionsCount,
      payload.subject,
      payload.bodyText,
      payload.bodyHtml,
      deliveryStatus,
      nowIso
    );

    const inserted = db
      .prepare('SELECT * FROM daily_digest_logs WHERE id = ?')
      .get(res.lastInsertRowid) as DigestLogRow;
    dispatched.push(inserted);
  }

  return dispatched;
}

export function buildEmlFromDigestLog(log: DigestLogRow): string {
  const boundary = `kryptocr-${log.id}-${Date.now()}`;
  return [
    `From: KryptOCR Digest Bot <noreply@kryptocr.local>`,
    `To: ${log.recipient_name} <${log.recipient_email}>`,
    `Subject: ${log.subject}`,
    `Date: ${new Date(log.sent_at).toUTCString()}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: text/plain; charset="utf-8"`,
    ``,
    log.body_text,
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset="utf-8"`,
    ``,
    log.body_html,
    ``,
    `--${boundary}--`,
  ].join('\r\n');
}

let schedulerStarted = false;
export function startDailyDigestScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  setInterval(() => {
    try {
      const db = getDb();
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const todayIso = now.toISOString().slice(0, 10);
      const dueConfigs = db
        .prepare('SELECT * FROM daily_digest_configs WHERE enabled = 1 AND schedule_time = ?')
        .all(hhmm) as DigestConfigRow[];

      for (const cfg of dueConfigs) {
        const alreadySentToday = db
          .prepare(
            'SELECT COUNT(*) as c FROM daily_digest_logs WHERE centre_name = ? AND recipient_email = ? AND substr(sent_at, 1, 10) = ?'
          )
          .get(cfg.centre_name, cfg.manager_email, todayIso) as { c: number };
        if (alreadySentToday.c === 0) {
          void dispatchDailyDigests({ configId: cfg.id });
        }
      }
    } catch {
      // keep background scheduler resilient
    }
  }, 60_000);
}
