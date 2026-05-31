#!/usr/bin/env node
// Database Backup Script
// Run with: pnpm db:backup

import { exec } from 'child_process';
import { promisify } from 'util';
import { mkdir, readdir, stat, unlink } from 'fs/promises';
import { join } from 'path';

const execAsync = promisify(exec);

async function backupDatabase() {
	console.log('🔄 Starting database backup...');

	const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
	const backupDir = join(process.cwd(), 'backups');
	const backupFile = join(backupDir, `backup-${timestamp}.sql`);

	try {
		// Create backups directory if it doesn't exist
		await mkdir(backupDir, { recursive: true });

		// Get database URL
		const databaseUrl = process.env.DATABASE_URL;
		if (!databaseUrl) {
			throw new Error('DATABASE_URL not found in environment variables');
		}

		// Run pg_dump
		console.log('📦 Creating backup...');
		const { stdout, stderr } = await execAsync(`pg_dump "${databaseUrl}" > "${backupFile}"`);

		if (stderr) {
			console.error('⚠️  Warnings:', stderr);
		}

		console.log(`✅ Backup created successfully: ${backupFile}`);

		// Get file size
		const backupStats = await stat(backupFile);
		console.log(`📊 Backup size: ${(backupStats.size / 1024 / 1024).toFixed(2)} MB`);

		// Clean up old backups (keep last 7 days)
		await cleanOldBackups(backupDir, 7);

		return backupFile;
	} catch (error) {
		console.error('❌ Backup failed:', error);
		throw error;
	}
}

async function cleanOldBackups(backupDir: string, daysToKeep: number) {
	console.log(`🧹 Cleaning backups older than ${daysToKeep} days...`);

	try {
		const cutoff = Date.now() - daysToKeep * 24 * 60 * 60 * 1000;
		const files = await readdir(backupDir);

		await Promise.all(
			files
				.filter((file) => file.endsWith('.sql'))
				.map(async (file) => {
					const path = join(backupDir, file);
					const stats = await stat(path);
					if (stats.mtimeMs < cutoff) {
						await unlink(path);
					}
				})
		);

		console.log('✅ Old backups cleaned');
	} catch (error) {
		console.error('⚠️  Failed to clean old backups:', error);
	}
}

// Run backup
backupDatabase()
	.then(() => {
		console.log('✅ Backup completed successfully');
		process.exit(0);
	})
	.catch((error) => {
		console.error('❌ Backup failed:', error);
		process.exit(1);
	});
