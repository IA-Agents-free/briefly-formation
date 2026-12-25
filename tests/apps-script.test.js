const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('Discord-only login, Staff verification, OTP, and formation workflows', () => {
  const adminDiscordId = '323456789012345678';
  const properties = new Map([
    ['SPREADSHEET_ID', 'test-sheet'],
    ['ADMIN_DISCORD_ID', adminDiscordId],
    ['SESSION_SECRET', 'a-test-session-secret-that-is-longer-than-thirty-two-characters'],
    ['DISCORD_BOT_TOKEN', 'test-token'],
    ['DISCORD_GUILD_ID', '999999999999999999'],
    ['DISCORD_STAFF_ROLE_ID', '888888888888888888']
  ]);
  const tabs = new Map();
  const cache = new Map();
  let sentCode = '';
  const goodDiscordId = '223456789012345678';
  const noRoleDiscordId = '123456789012345678';
  const staffRoleId = '888888888888888888';

  const utilities = {
    getUuid: () => crypto.randomUUID(),
    computeDigest: (_algorithm, value) => crypto.createHash('sha256').update(value).digest(),
    computeHmacSha256Signature: (value, secret) => crypto.createHmac('sha256', secret).update(value).digest(),
    base64EncodeWebSafe: value => Buffer.from(value).toString('base64url'),
    DigestAlgorithm: { SHA_256: 'sha256' }
  };
  const response = (status, value) => ({
    getResponseCode: () => status,
    getContentText: () => JSON.stringify(value)
  });
  const context = {
    console,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => properties.get(key) || null,
      setProperty: (key, value) => properties.set(key, value)
    }) },
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: name => tabs.get(name) || null,
        insertSheet: name => {
          const sheet = {
            rows: [],
            getLastRow() { return this.rows.length; },
            appendRow(row) { this.rows.push(row); },
            clearContents() { this.rows = []; },
            getRange(startRow, startColumn, rowCount, columnCount) {
              return {
                setValues: values => { sheet.rows = values.map(row => row.slice()); },
                getValues: () => sheet.rows.slice(startRow - 1, startRow - 1 + rowCount)
                  .map(row => row.slice(startColumn - 1, startColumn - 1 + columnCount))
              };
            }
          };
          tabs.set(name, sheet);
          return sheet;
        }
      })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({
      get: key => {
        const entry = cache.get(key);
        if (!entry || entry.expires <= Date.now()) return null;
        return entry.value;
      },
      put: (key, value, seconds) => cache.set(key, { value, expires: Date.now() + seconds * 1000 }),
      remove: key => cache.delete(key)
    }) },
    Utilities: utilities,
    UrlFetchApp: { fetch: (url, options = {}) => {
      if (url.includes('/guilds/')) {
        const roles = url.endsWith('/' + goodDiscordId) || url.endsWith('/' + adminDiscordId) ? [staffRoleId] : [];
        return response(200, { roles, user: { global_name: url.endsWith('/' + goodDiscordId) ? 'staffmember' : 'polo2738jiji' } });
      }
      if (url.endsWith('/users/@me/channels')) return response(200, { id: 'test-dm-channel' });
      if (url.endsWith('/channels/test-dm-channel/messages')) {
        sentCode = JSON.parse(options.payload).content.match(/\d{6}/)[0];
        return response(200, { id: 'test-message' });
      }
      throw new Error(`Unexpected Discord request: ${url}`);
    } },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
      createHtmlOutputFromFile: name => ({
        setTitle(title) { this.title = title; return this; },
        setXFrameOptionsMode(mode) { this.mode = mode; return this; },
        name
      })
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), context);
  const appHtml = fs.readFileSync(path.join(__dirname, '../apps-script/App.html'), 'utf8');
  assert.doesNotMatch(appHtml, /Unexpected embedding origin/);

  assert.match(context.setupBrieflyFormation(), /prêt/);
  assert.equal(context.doGet().mode, 'ALLOWALL');
  assert.equal(context.getConfig().discordReady, true);
  assert.equal(context.getConfig().discordReady, true);
  const denied = context.beginLogin({ discordId: noRoleDiscordId });
  assert.equal(denied.ok, false);
  assert.match(denied.error, /rôle Staff/);
  assert.equal(sentCode, '');

  const challenge = context.beginLogin({ discordId: goodDiscordId });
  assert.equal(challenge.ok, true, challenge.error);
  assert.match(challenge.message, /Rôle Staff vérifié/);
  assert.match(sentCode, /^\d{6}$/);
  const wrongCode = sentCode === '000000' ? '000001' : '000000';
  assert.equal(context.verifyLogin({ discordId: goodDiscordId, code: wrongCode }).ok, false);

  const verified = context.verifyLogin({ discordId: goodDiscordId, code: sentCode });
  assert.equal(verified.ok, true, verified.error);
  assert.equal(verified.user.role, 'user');
  assert.equal(context.verifyLogin({ discordId: goodDiscordId, code: sentCode }).ok, false);

  const unauthorized = context.reviewApplication(verified.token, 'unknown', 'accepted');
  assert.equal(unauthorized.ok, false);
  assert.match(unauthorized.error, /Accès réservé/);
  assert.equal(context.applyForCourse(verified.token).ok, true);
  assert.equal(context.applyForCourse(verified.token).ok, false);

  const adminChallenge = context.beginLogin({ discordId: adminDiscordId });
  assert.equal(adminChallenge.ok, true, adminChallenge.error);
  const adminLogin = context.verifyLogin({ discordId: adminDiscordId, code: sentCode });
  assert.equal(adminLogin.ok, true, adminLogin.error);
  assert.equal(adminLogin.user.role, 'admin');
  const adminDashboard = context.dashboard(adminLogin.token);
  assert.equal(adminDashboard.pendingCount, 1);
  assert.equal(adminDashboard.requests[0].username, 'staffmember');
  assert.equal(context.reviewApplication(adminLogin.token, adminDashboard.requests[0].id, 'accepted').ok, true);
  assert.equal(context.dashboard(verified.token).requests[0].status, 'accepted');

  assert.equal(context.logout(verified.token).ok, true);
  assert.equal(context.dashboard(verified.token).ok, false);
  const persisted = JSON.stringify(Array.from(tabs.entries()).map(([name, sheet]) => [name, sheet.rows]));
  assert.equal(persisted.includes(sentCode), false);
  assert.equal(persisted.includes('passwordHash'), false);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../apps-script/App.html'), 'utf8'), /Créer un compte|name="password"/);
});
