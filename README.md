# VCS People Hub

A private HR and recruitment portal built with React, Vinext, Cloudflare Workers and D1.

## Workflow

1. Add partners and their contacts.
2. Add a JD, select its partner, and paste the complete description.
3. Create candidate profiles with contact, skills, experience, compensation, notice period and a PDF or Word resume attachment.
4. Link a candidate to one or more JDs from Applications or the candidate/JD detail screen. Every link has a separate stage, interview, follow-up and notes. Duplicate candidate/JD pairs are prevented by a database constraint.
5. Manage employee details independently. Use statuses to archive inactive or closed records.

IDs use type prefixes and full UUIDs. The detail screen displays the complete immutable ID; lists show an abbreviated version. CSV exports include full IDs and all stored fields. Resume attachments support PDF, DOC and DOCX up to 10 MB. Payroll, attendance and leave workflows are outside this version.

## Access and storage

The hosted Site starts owner-private with ChatGPT sign-in. D1 stores records and attachment metadata across devices. Private R2 storage holds resume files. Lossless gzip is used only if smaller; every upload is round-trip verified with SHA-256, and every download is verified before returning the exact original filename and bytes. Already compact files are stored unchanged. Replacing a resume keeps the previous file until the replacement is stored successfully. Existing external resume links are preserved for older candidates. Sites access controls define who may access the workspace; there are no additional in-app roles. Keep the Site private unless access and membership requirements are explicitly reviewed. Local preview uses a simulated identity only on loopback. Local and production databases are separate; QA records are local only.

## Development

Node 22.13 or later. Run `npm ci`, `npm run dev`, `npm run db:generate` after schema changes, and `npm run build`. The Sites skill helpers are used for hosted packaging and publication. Apply generated migrations to local D1 using the command in the starter documentation before using the API locally. Hosted migrations apply during Sites deployment.

`node node_modules/typescript/bin/tsc --noEmit` checks types. `node scripts/check-hrms.mjs` runs integration checks against an empty local database at 127.0.0.1:5173. It creates QA records and must never target production. Interviews are entered as India time (IST); follow-ups are date-only.

`node scripts/check-resumes.mjs` checks the local resume API (requires local D1 migrations and R2 binding). It verifies authentication, upload limits, file signatures, compression, exact-byte downloads, replacement and failed replacement safety. QA fixtures remain in the local database only.
