import 'dotenv/config';
import { initDatabase, seedDemoData } from './db.js';

initDatabase();
const force = process.argv.includes('--force');
const seeded = seedDemoData({ force });
console.log(seeded ? 'Seeded AttendPay synthetic demo data.' : 'Demo data already exists (pass --force to reset).');
