import assert from 'node:assert/strict';
import {
  runSecretGuard,
  checkFile,
  checkTauriConf,
  checkEnvExample,
  scanInfrastructureUrls,
  scanTextContent,
  isBlockedPath,
  BLOCKED_UPDATER_PUBKEY_PREFIX,
  runHeadTrackedFileScan,
  runHistorySecretScan,
} from './pre-commit-secrets.mjs';

function check(stagedFiles) {
  return runSecretGuard({ stagedFiles });
}

// Blocked paths
for (const file of [
  '.env',
  '.env.production',
  'credentials.json',
  'release-assets/latest.json',
  'signing/nexusnote.key',
  'signing/nexusmark.key.pub',
  'tauri.updater.conf.json',
  'apps/desktop/dist/assets/env-D6ilNUQa.js',
  '.claude/settings.local.json',
  'release/foo.sig',
]) {
  const result = check([file]);
  assert.equal(result.ok, false, `should block ${file}`);
  assert.ok(result.issues.some((issue) => issue.includes(file)), file);
}

assert.equal(isBlockedPath('dist/foo.js'), true);
assert.equal(isBlockedPath('src/foo.ts'), false);

// tauri.conf.json — empty pubkey/endpoints OK
{
  const okConf = JSON.stringify({
    plugins: { updater: { endpoints: [], pubkey: '' } },
  });
  assert.deepEqual(checkTauriConf(okConf, 'src-tauri/tauri.conf.json'), []);
}

// tauri.conf.json — production pubkey blocked
{
  const badConf = JSON.stringify({
    plugins: { updater: { endpoints: [], pubkey: `${BLOCKED_UPDATER_PUBKEY_PREFIX}rest` } },
  });
  const issues = checkTauriConf(badConf, 'src-tauri/tauri.conf.json');
  assert.ok(issues.length > 0);
}

// tauri.conf.json — production endpoint blocked
{
  const badConf = JSON.stringify({
    plugins: {
      updater: {
        endpoints: ['https://example.' + 'execute-' + 'api.us-east-2.amazonaws.com/dev/api/apps/nexusnote/updates/latest'],
        pubkey: '',
      },
    },
  });
  const issues = checkTauriConf(badConf, 'src-tauri/tauri.conf.json');
  assert.ok(issues.some((i) => i.includes('endpoints')));
}

// .env.example — empty values OK
{
  const content = [
    'VITE_NEXUSTOOLS_API_URL=',
    'NEXUSTOOLS_CONFIG_KEY=',
    'NEXUSNOTE_SIGNING_PRIVATE_KEY_PASSWORD=',
  ].join('\n');
  assert.deepEqual(checkEnvExample(content, '.env.example'), []);
}

// .env.example — filled values blocked
{
  const content = 'VITE_NEXUSTOOLS_API_URL=https://api.example.com';
  const issues = checkEnvExample(content, '.env.example');
  assert.ok(issues.some((i) => i.includes('VITE_NEXUSTOOLS_API_URL')));
}

// infrastructure URLs in source
{
  const issues = scanInfrastructureUrls(
    'const x = "https://gw.' + 'execute-' + 'api.us-east-2.amazonaws.com/dev";',
    'scripts/foo.mjs',
  );
  assert.ok(issues.length >= 1);
}

// staged .env.example with injected readContent (no git index required)
{
  const content = [
    'VITE_NEXUSTOOLS_API_URL=',
    'NEXUSTOOLS_CONFIG_KEY=',
    'NEXUSNOTE_SIGNING_PRIVATE_KEY_PASSWORD=',
  ].join('\n');
  const issues = checkFile('.env.example', { readContent: () => content });
  assert.equal(issues.length, 0);
}

// token patterns — construct at runtime so the source file is not a contiguous GitHub secret
{
  const fakeGhp = `ghp_${'abcdefghijklmnopqrstuvwxyz1234567890ab'}`;
  const issues = scanTextContent(`key=${fakeGhp}`);
  assert.ok(issues.some((i) => i.includes('GitHub personal access token')));
}

{
  const issues = scanTextContent('sk-or-placeholder only');
  assert.equal(issues.length, 0);
}

{
  const fakeStripe = `sk_live_${'abcdefghijklmnopqrst'}`;
  const issues = scanTextContent(fakeStripe);
  assert.ok(issues.some((i) => i.includes('Stripe')));
}

{
  const fakeGoogle = `AIza${'x'.repeat(35)}`;
  const issues = scanTextContent(fakeGoogle);
  assert.ok(issues.some((i) => i.includes('Google API key')));
}

// hook test files may contain fake tokens — must not block commit
{
  const fakeToken = `ghp_${'abcdefghijklmnopqrstuvwxyz1234567890ab'}`;
  const issues = checkFile('scripts/hooks/pre-commit-secrets.test.mjs', {
    readContent: () => `const x = '${fakeToken}';\n`,
  });
  assert.equal(issues.length, 0);
}

{
  const head = runHeadTrackedFileScan();
  assert.equal(head.ok, true, (head.issues || []).join('\n'));
}

{
  const history = runHistorySecretScan();
  assert.equal(history.ok, true, (history.issues || []).join('\n'));
}

console.log('[pre-commit-secrets.test] all checks passed');
