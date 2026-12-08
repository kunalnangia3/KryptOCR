// Verifies native modules load from their prebuilt binaries.
try {
  const Database = require('better-sqlite3');
  const db = new Database(':memory:');
  db.prepare('select 1').get();
  db.close();
  require('sharp');
  console.log('native modules OK (better-sqlite3, sharp)');
} catch (err) {
  console.error('native module check FAILED:', err && err.message ? err.message : err);
  process.exit(1);
}
