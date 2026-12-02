const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mysql = require('mysql2/promise');

async function applyAuthMigration() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    database: process.env.DB_NAME || 'taskflow',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  try {
    const [columns] = await connection.execute(
      'SELECT COUNT(*) AS total FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=?',
      [process.env.DB_NAME || 'taskflow', 'tasks', 'owner_id'],
    );
    if (Number(columns[0].total) > 0) {
      console.log('TaskFlow account migration is already applied.');
      return;
    }
    await connection.query(fs.readFileSync(path.join(__dirname, 'migrate-auth.sql'), 'utf8'));
    console.log('TaskFlow account migration applied.');
  } finally {
    await connection.end();
  }
}

applyAuthMigration().catch(error => {
  console.error('Could not apply the account migration:', error.message);
  process.exitCode = 1;
});
