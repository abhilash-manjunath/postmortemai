'use strict';
const { paidClient, makeStore } = require('../src/paid.cjs');
async function main() {
  const [command, org, arg1, arg2, ...extra] = process.argv.slice(2);
  if (extra.length || !['init', 'entitlement', 'issue-key', 'revoke-key', 'usage'].includes(command) ||
      (command === 'init' ? org !== undefined : !org) ||
      (command === 'entitlement' ? !arg1 || !arg2 : arg2 !== undefined) ||
      (['init', 'issue-key'].includes(command) && arg1 !== undefined) ||
      (['revoke-key', 'usage'].includes(command) && !arg1)) {
    throw new Error('See DEVELOPER-SETUP.md for command syntax.');
  }
  const client = paidClient();
  const store = makeStore(client);
  switch (command) {
    case 'init':
      try { await client.createTable(); } catch (e) { if (e.statusCode !== 409) throw e; }
      console.log('Developer table ready.');
      break;
    case 'entitlement':
      if (!/^\d+$/.test(arg1)) throw new Error('Invalid monthly attempt limit.');
      await store.setEntitlement(org, Number(arg1), arg2);
      console.log('Entitlement updated.');
      break;
    case 'issue-key': {
      const key = await store.createKey(org);
      console.log('Store this API key directly in a secure secret manager. It cannot be retrieved again.');
      console.log('Key ID: ' + key.id);
      console.log('API key: ' + key.token);
      break;
    }
    case 'revoke-key':
      await store.revokeKey(org, arg1);
      console.log('Key revoked.');
      break;
    case 'usage':
      console.log(JSON.stringify(await store.adminUsage(org, arg1)));
      break;
  }
}
main().catch(() => {
  // Never print Azure error bodies, credentials, or hashes.
  console.error('Developer administration failed. Check command arguments, storage configuration, record state and permissions. See DEVELOPER-SETUP.md.');
  process.exitCode = 1;
});
