import { z } from 'zod';
export const stages = ['Sourced','Submitted','Screening','Interview','Offered','Joined','Rejected','Withdrawn'];
export const kinds = ['employees','candidates','jds','partners'] as const;
const s = z.string().trim().max(500).default('');
const email = z.union([z.literal(''),z.string().trim().email().max(254)]).default('');
export const recordSchema = z.object({
 name:z.string().trim().min(1,'Name or job title is required').max(160), email, phone:s, location:s,
 status:s, notes:z.string().max(10000).default(''), skills:s, experience:s, currentCtc:s, expectedCtc:s,
 noticePeriod:s, source:s, resumeUrl:z.union([z.literal(''),z.string().url().refine(v=>/^https?:\/\//.test(v),'Use an HTTPS or HTTP link')]).default(''),
 department:s, designation:s, joiningDate:s, manager:s, employmentType:s,
 contactPerson:s, website:s, partnerId:s, partnerReference:s, description:z.string().max(50000).default(''),
 workMode:s, budget:s, openings:s, priority:s, deadline:s,
});
export const applicationSchema = z.object({candidateId:z.string().min(1),jdId:z.string().min(1),
 status:z.enum(stages as [string,...string[]]),interviewDate:s,followUpDate:s,notes:z.string().max(10000).default('')});
