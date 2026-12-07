
require('dotenv').config({ path: '.env.local' });
require('dotenv').config({ path: '.env' });

const { PrismaClient } = require('@prisma/client');
const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
    console.error('DATABASE_URL is not set (.env.local / .env)');
    process.exit(1);
}

// Prisma 7 需要显式 driver adapter；裸 new PrismaClient() 无法连接数据库
const pool = new Pool({ connectionString });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
    try {
        console.log('Attempting to connect to database...');
        const userCount = await prisma.user.count();
        console.log(`Connection successful. User count: ${userCount}`);
    } catch (error) {
        console.error('Database connection failed:');
        console.error(error);
        process.exitCode = 1;
    } finally {
        await prisma.$disconnect().catch(() => undefined);
        await pool.end().catch(() => undefined);
    }
}

main();
