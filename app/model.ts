import { z } from "zod";

export const stages = [
  "Sourced",
  "Submitted",
  "Screening",
  "Interview",
  "Offered",
  "Joined",
  "Rejected",
  "Withdrawn",
];

export const kinds = ["employees", "candidates", "jds", "partners"] as const;
export const blockStatuses = ["Blocked", "Selected", "Rejected", "On hold"] as const;
export const candidateStatuses = ["Available", "Hired", "Placed", "Unavailable"] as const;
export const jdEmploymentTypes = ["Full-time", "Contract", "Other"] as const;
export const contractExtendOptions = ["Yes", "No", "Maybe"] as const;
export const salaryTypes = ["Fixed", "Range"] as const;

const s = z.string().trim().max(500).default("");
const email = z.union([z.literal(""), z.string().trim().email().max(254)]).default("");

export const recordSchema = z.object({
  name: z.string().trim().min(1, "Name or job title is required").max(160),
  email,
  phone: s,
  location: s,
  status: s,
  notes: z.string().max(10000).default(""),
  skills: s,
  experience: s,
  currentCtc: s,
  expectedCtc: s,
  noticePeriod: s,
  source: s,
  resumeUrl: z
    .union([
      z.literal(""),
      z.string().url().refine((v) => /^https?:\/\//.test(v), "Use an HTTPS or HTTP link"),
    ])
    .default(""),
  department: s,
  designation: s,
  joiningDate: s,
  manager: s,
  employmentType: s,
  candidateId: s,
  partnerIds: z.array(z.string().trim().min(1)).default([]),
  contactPerson: s,
  website: s,
  ownerUserId: s,
  ownerName: s,
  ownerEmail: s,
  ownerRole: s,
  partnerId: s,
  partnerReference: s,
  description: z.string().max(50000).default(""),
  workMode: s,
  budget: s,
  openings: s,
  priority: s,
  deadline: s,
  contractDuration: s,
  contractExtendable: s,
  workingHours: s,
  salaryType: s,
  salaryMin: s,
  salaryMax: s,
  salaryCurrency: z.string().trim().max(16).default("INR"),
});

export const applicationSchema = z.object({
  candidateId: z.string().min(1),
  jdId: z.string().min(1),
  status: z.enum(stages as [string, ...string[]]),
  interviewDate: s,
  followUpDate: s,
  notes: z.string().max(10000).default(""),
});

export const blockSchema = z.object({
  candidateId: z.string().min(1, "Candidate is required"),
  partnerId: z.string().default(""),
  jdId: z.string().default(""),
  status: z.enum(blockStatuses),
  notes: z.string().max(10000).default(""),
});
