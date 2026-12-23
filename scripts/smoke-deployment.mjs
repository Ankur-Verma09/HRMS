// Run after deployment: node scripts/smoke-deployment.mjs https://people.vcs.org.in
const root = new URL(process.argv[2] || 'https://people.vcs.org.in');
if (root.protocol !== 'https:' || root.pathname !== '/' || root.search || root.hash) {
  throw new Error('Supply an HTTPS site origin.');
}

const checks = [
  ['home', '/', 200, async response => (await response.text()).includes('<html')],
  ['anonymous-session', '/auth/session', 401, async response => (await response.json()).authenticated === false],
  ['data-protected', '/api/data', 401, async response => typeof (await response.json()).error === 'string'],
  ['resume-protected', '/api/resume?id=CAN-000', 401, async response => typeof (await response.json()).error === 'string']
];

let failures = 0;
for (const [name, path, expected, validate] of checks) {
  try {
    const response = await fetch(new URL(path, root), {
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
      headers: { 'Cache-Control': 'no-cache' }
    });
    const valid = response.status === expected && await validate(response);
    console.log(`${valid ? 'PASS' : 'FAIL'} ${name} (${response.status})`);
    if (!valid) failures++;
  } catch (_) {
    console.log(`FAIL ${name} (unreachable)`);
    failures++;
  }
}

if (failures) process.exitCode = 1;
