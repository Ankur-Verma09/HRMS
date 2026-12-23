import { sqliteTable, text, integer, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const resumes = sqliteTable('resumes', {
 candidateId:text('candidate_id').primaryKey().references(()=>records.id),
 objectKey:text('object_key').notNull(),filename:text('filename').notNull(),mime:text('mime').notNull(),
 originalSize:integer('original_size').notNull(),storedSize:integer('stored_size').notNull(),
 encoding:text('encoding').notNull(),sha256:text('sha256').notNull(),updatedAt:text('updated_at').notNull(),
 downloadCount:integer('download_count').notNull().default(0),
});
export const records = sqliteTable('records', {
 id: text('id').primaryKey(), kind: text('kind').notNull(), data: text('data').notNull(),
 createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
});
export const applications = sqliteTable('applications', {
 id:text('id').primaryKey(),candidateId:text('candidate_id').notNull().references(()=>records.id),
 jdId:text('jd_id').notNull().references(()=>records.id),data:text('data').notNull(),
 createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[uniqueIndex('candidate_jd_unique').on(t.candidateId,t.jdId)]);
export const loginTransactions = sqliteTable('login_transactions', {
 stateHash: text('state_hash').primaryKey(),
 verifier: text('verifier').notNull(),
 nonce: text('nonce').notNull(),
 returnTo: text('return_to').notNull().default('/'),
 expiresAt: integer('expires_at').notNull(),
});
export const authSessions = sqliteTable('auth_sessions', {
 tokenHash: text('token_hash').primaryKey(),
 userId: text('user_id').notNull(),
 email: text('email').notNull(),
 name: text('name').notNull(),
 role: text('role').notNull(),
 hasAccess: integer('has_access').notNull().default(0),
 providerToken: text('provider_token'),
 csrfHash: text('csrf_hash').notNull(),
 idleExpiresAt: integer('idle_expires_at').notNull(),
 absoluteExpiresAt: integer('absolute_expires_at').notNull(),
 createdAt: text('created_at').notNull(),
 lastSeenAt: integer('last_seen_at').notNull(),
});
export const candidateBlocks = sqliteTable('candidate_blocks', {
 id: text('id').primaryKey(),
 candidateId: text('candidate_id').notNull().references(() => records.id),
 partnerId: text('partner_id').notNull().references(() => records.id),
 jdId: text('jd_id').notNull().default(''),
 status: text('status').notNull(),
 notes: text('notes').notNull().default(''),
 blockedByUserId: text('blocked_by_user_id').notNull().default(''),
 createdAt: text('created_at').notNull(),
 updatedAt: text('updated_at').notNull(),
}, t => [uniqueIndex('candidate_partner_block_unique').on(t.candidateId, t.partnerId)]);
export const resumeDownloads = sqliteTable('resume_downloads', {
 id: text('id').primaryKey(),
 candidateId: text('candidate_id').notNull().references(() => records.id),
 userId: text('user_id').notNull(),
 userEmail: text('user_email').notNull(),
 userRole: text('user_role').notNull(),
 partnerId: text('partner_id').notNull().default(''),
 action: text('action').notNull().default('download'),
 downloadedAt: text('downloaded_at').notNull(),
});
