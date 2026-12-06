import { sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
export const records = sqliteTable('records', {
 id: text('id').primaryKey(), kind: text('kind').notNull(), data: text('data').notNull(),
 createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
});
export const applications = sqliteTable('applications', {
 id:text('id').primaryKey(),candidateId:text('candidate_id').notNull().references(()=>records.id),
 jdId:text('jd_id').notNull().references(()=>records.id),data:text('data').notNull(),
 createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[uniqueIndex('candidate_jd_unique').on(t.candidateId,t.jdId)]);
