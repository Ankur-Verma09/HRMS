import { sqliteTable, text, integer, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const resumes = sqliteTable('resumes', {
 candidateId:text('candidate_id').primaryKey().references(()=>records.id),
 objectKey:text('object_key').notNull(),filename:text('filename').notNull(),mime:text('mime').notNull(),
 originalSize:integer('original_size').notNull(),storedSize:integer('stored_size').notNull(),
 encoding:text('encoding').notNull(),sha256:text('sha256').notNull(),updatedAt:text('updated_at').notNull(),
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
