const TABLES_ = {
  Users: ['id', 'payload'],
  Requests: ['id', 'payload'],
  Sessions: ['id', 'payload'],
  Codes: ['id', 'payload']
};
const CODE_TTL_MS_ = 10 * 60 * 1000;
const SESSION_TTL_MS_ = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_ROUNDS_ = 12000;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('App')
    .setTitle('Briefly Formation')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function setupBrieflyFormation() {
  const props = PropertiesService.getScriptProperties();
  const required = ['SPREADSHEET_ID', 'ADMIN_PASSWORD', 'SESSION_SECRET'];
  const missing = required.filter(key => !props.getProperty(key));
  if (missing.length) throw new Error('Configurez les propriétés de script requises : ' + missing.join(', '));
  if (props.getProperty('ADMIN_PASSWORD').length < 12) throw new Error('ADMIN_PASSWORD doit contenir au moins 12 caractères.');
  if (props.getProperty('SESSION_SECRET').length < 32) throw new Error('SESSION_SECRET doit contenir au moins 32 caractères.');
  const spreadsheet = SpreadsheetApp.openById(props.getProperty('SPREADSHEET_ID'));
  Object.keys(TABLES_).forEach(name => {
    let sheet = spreadsheet.getSheetByName(name);
    if (!sheet) sheet = spreadsheet.insertSheet(name);
    if (!sheet.getLastRow()) sheet.appendRow(TABLES_[name]);
  });
  ensureAdmin_();
  return 'Briefly Formation est prêt. Les onglets sont configurés et le compte administrateur est initialisé.';
}

function getConfig() {
  const props = PropertiesService.getScriptProperties();
  return {
    discordReady: Boolean(props.getProperty('DISCORD_BOT_TOKEN') && props.getProperty('DISCORD_GUILD_ID') && props.getProperty('DISCORD_STAFF_ROLE_ID')),
    developmentCodes: props.getProperty('APP_ENV') === 'development' && props.getProperty('DEV_VERIFICATION_CODES') === 'true'
  };
}

function registerAccount(input) {
  return runSafely_(() => {
    const username = cleanUsername_(input && input.username);
    const password = validatePassword_(input && input.password);
    const discordId = String(input && input.discordId || '').trim();
    if (!username || !password || !/^\d{17,20}$/.test(discordId)) throw new Error('Vérifiez votre nom, votre mot de passe (12 caractères minimum) et votre identifiant Discord.');
    const config = getConfig();
    if (!config.discordReady && !config.developmentCodes) throw new Error('La vérification du rôle Discord n’est pas configurée. Les inscriptions sont indisponibles.');
    if (isRateLimited_('register:' + digest_(discordId), 5, 15 * 60)) throw new Error('Trop de demandes. Réessayez dans 15 minutes.');
    incrementRate_('register:' + digest_(discordId), 15 * 60);
    if (config.discordReady) {
      const membership = verifyStaffRole_(discordId);
      if (membership === 'not-member') throw new Error('Cet identifiant Discord ne fait pas partie du serveur configuré.');
      if (membership === 'no-role') throw new Error('Votre compte Discord ne possède pas le rôle Staff requis.');
      if (membership !== 'ok') throw new Error('La vérification auprès de Discord a échoué. Réessayez plus tard.');
    }
    const registration = withLock_(() => {
      const users = readTable_('Users');
      const codes = readTable_('Codes').filter(code => code.expiresAt > Date.now());
      if (users.some(user => user.username.toLowerCase() === username.toLowerCase() || user.discordId === discordId)
        || codes.some(code => code.username.toLowerCase() === username.toLowerCase() || code.discordId === discordId)) {
        throw new Error('Ce nom d’utilisateur ou cet identifiant Discord est déjà utilisé ou en attente.');
      }
      const code = randomCode_();
      const pending = {
        id: Utilities.getUuid(), username, passwordHash: hashPassword_(password),
        discordId, codeHash: secretDigest_(code), attempts: 0, expiresAt: Date.now() + CODE_TTL_MS_
      };
      codes.push(pending);
      writeTable_('Codes', codes);
      return { pending, code };
    });
    if (config.developmentCodes && !config.discordReady) {
      return { ok: true, message: 'Code de développement généré; aucun rôle Discord n’a été vérifié.', developmentCode: registration.code };
    }
    try {
      sendDiscordCode_(discordId, registration.code);
    } catch (error) {
      withLock_(() => writeTable_('Codes', readTable_('Codes').filter(item => item.id !== registration.pending.id)));
      console.error('Discord DM failed: ' + error.message);
      throw new Error('Le bot n’a pas pu envoyer le message privé. Vérifiez sa configuration et ses autorisations.');
    }
    return { ok: true, message: 'Rôle Staff vérifié. Le bot vous a envoyé un code en message privé; il expire dans 10 minutes.' };
  });
}

function verifySignup(input) {
  return runSafely_(() => withLock_(() => {
    const username = cleanUsername_(input && input.username);
    const code = String(input && input.code || '');
    if (!username || !/^\d{6}$/.test(code)) throw new Error('Saisissez votre nom d’utilisateur et le code à 6 chiffres.');
    const codes = readTable_('Codes');
    const pending = codes.find(item => item.username.toLowerCase() === username.toLowerCase());
    if (!pending || pending.expiresAt <= Date.now()) {
      writeTable_('Codes', codes.filter(item => item.expiresAt > Date.now()));
      throw new Error('Code absent ou expiré. Recommencez l’inscription.');
    }
    pending.attempts++;
    if (pending.attempts > 5 || !constantEqual_(pending.codeHash, secretDigest_(code))) {
      writeTable_('Codes', pending.attempts >= 5 ? codes.filter(item => item.id !== pending.id) : codes);
      throw new Error('Code invalide. Après cinq essais, recommencez l’inscription.');
    }
    const users = readTable_('Users');
    if (users.some(user => user.username.toLowerCase() === username.toLowerCase() || user.discordId === pending.discordId)) {
      writeTable_('Codes', codes.filter(item => item.id !== pending.id));
      throw new Error('Ce nom ou cet identifiant Discord est déjà associé à un compte.');
    }
    const user = {
      id: Utilities.getUuid(), username: pending.username, passwordHash: pending.passwordHash,
      discordId: pending.discordId, role: 'user', createdAt: new Date().toISOString()
    };
    users.push(user);
    writeTable_('Users', users);
    writeTable_('Codes', codes.filter(item => item.id !== pending.id));
    const token = createSession_(user);
    return { ok: true, user: publicUser_(user), token };
  }));
}

function login(input) {
  return runSafely_(() => withLock_(() => {
    const username = cleanUsername_(input && input.username);
    const password = String(input && input.password || '').slice(0, 200);
    if (!username || !password) throw new Error('Identifiants incorrects.');
    const rateKey = 'login:' + digest_(username.toLowerCase());
    if (isRateLimited_(rateKey, 10, 15 * 60)) throw new Error('Trop de tentatives. Réessayez dans 15 minutes.');
    const users = readTable_('Users');
    const user = users.find(item => item.username.toLowerCase() === username.toLowerCase());
    if (!user || !verifyPassword_(user.passwordHash, password)) {
      incrementRate_(rateKey, 15 * 60);
      throw new Error('Identifiants incorrects.');
    }
    clearRate_(rateKey);
    return { ok: true, user: publicUser_(user), token: createSession_(user) };
  }));
}

function dashboard(token) {
  return runSafely_(() => {
    const user = requireUser_(token);
    const requests = readTable_('Requests');
    const users = readTable_('Users');
    const visible = user.role === 'admin'
      ? requests.map(request => Object.assign({}, request, { username: (users.find(item => item.id === request.userId) || {}).username || 'Compte inconnu' }))
      : requests.filter(request => request.userId === user.id);
    return {
      ok: true,
      user: publicUser_(user),
      requests: visible,
      pendingCount: user.role === 'admin' ? requests.filter(request => request.status === 'pending').length : 0
    };
  });
}

function applyForCourse(token) {
  return runSafely_(() => withLock_(() => {
    const user = requireUser_(token);
    if (user.role === 'admin') throw new Error('Le compte administrateur ne peut pas demander cette formation.');
    const requests = readTable_('Requests');
    if (requests.some(item => item.userId === user.id && item.status === 'pending')) throw new Error('Vous avez déjà une demande en attente.');
    requests.push({
      id: Utilities.getUuid(), userId: user.id, formation: 'Staff générale',
      status: 'pending', createdAt: new Date().toISOString(), decidedAt: null
    });
    writeTable_('Requests', requests);
    return { ok: true, message: 'Votre demande a été transmise à l’administration.' };
  }));
}

function reviewApplication(token, requestId, decision) {
  return runSafely_(() => withLock_(() => {
    const user = requireUser_(token);
    if (user.role !== 'admin') throw new Error('Accès réservé à l’administration.');
    if (!['accepted', 'rejected'].includes(decision)) throw new Error('Décision non valide.');
    const requests = readTable_('Requests');
    const request = requests.find(item => item.id === requestId);
    if (!request) throw new Error('Demande introuvable.');
    if (request.status !== 'pending') throw new Error('Cette demande a déjà été traitée.');
    request.status = decision;
    request.decidedAt = new Date().toISOString();
    writeTable_('Requests', requests);
    return { ok: true, message: decision === 'accepted' ? 'Demande acceptée.' : 'Demande refusée.' };
  }));
}

function logout(token) {
  return runSafely_(() => withLock_(() => {
    const hash = sessionHash_(String(token || ''));
    writeTable_('Sessions', readTable_('Sessions').filter(item => item.tokenHash !== hash));
    return { ok: true };
  }));
}

function ensureAdmin_() {
  const props = PropertiesService.getScriptProperties();
  const username = (props.getProperty('ADMIN_USERNAME') || 'polo2738jiji').trim();
  const password = props.getProperty('ADMIN_PASSWORD');
  if (!password || password.length < 12) throw new Error('Définissez ADMIN_PASSWORD (12 caractères minimum) dans les propriétés de script.');
  if (readTable_('Users').some(user => user.username.toLowerCase() === username.toLowerCase())) return;
  const users = readTable_('Users');
  users.push({
    id: Utilities.getUuid(), username, passwordHash: hashPassword_(password),
    discordId: '', role: 'admin', createdAt: new Date().toISOString()
  });
  writeTable_('Users', users);
}

function verifyStaffRole_(discordId) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('DISCORD_BOT_TOKEN');
  const guildId = props.getProperty('DISCORD_GUILD_ID');
  const roleId = props.getProperty('DISCORD_STAFF_ROLE_ID');
  try {
    const response = UrlFetchApp.fetch(
      'https://discord.com/api/v10/guilds/' + encodeURIComponent(guildId) + '/members/' + encodeURIComponent(discordId),
      { headers: { Authorization: 'Bot ' + token }, muteHttpExceptions: true }
    );
    if (response.getResponseCode() === 404) return 'not-member';
    if (response.getResponseCode() !== 200) return 'discord-error';
    const member = JSON.parse(response.getContentText());
    return Array.isArray(member.roles) && member.roles.includes(roleId) ? 'ok' : 'no-role';
  } catch (error) {
    console.error('Discord member lookup failed: ' + error.message);
    return 'discord-error';
  }
}

function sendDiscordCode_(discordId, code) {
  const token = PropertiesService.getScriptProperties().getProperty('DISCORD_BOT_TOKEN');
  const dm = discordRequest_('POST', 'users/@me/channels', token, { recipient_id: discordId });
  discordRequest_('POST', 'channels/' + encodeURIComponent(dm.id) + '/messages', token, {
    content: 'Votre code Briefly Formation est : **' + code + '**. Il expire dans 10 minutes.'
  });
}

function discordRequest_(method, endpoint, token, payload) {
  const response = UrlFetchApp.fetch('https://discord.com/api/v10/' + endpoint, {
    method: method.toLowerCase(), headers: { Authorization: 'Bot ' + token },
    contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) {
    throw new Error('Discord API returned ' + response.getResponseCode());
  }
  return JSON.parse(response.getContentText());
}

function createSession_(user) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const sessions = readTable_('Sessions').filter(item => item.expiresAt > Date.now());
  sessions.push({ id: Utilities.getUuid(), tokenHash: sessionHash_(token), userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS_ });
  writeTable_('Sessions', sessions);
  return token;
}

function requireUser_(token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 100) throw new Error('Connexion requise.');
  const hash = sessionHash_(token);
  const session = readTable_('Sessions').find(item => item.expiresAt > Date.now() && constantEqual_(item.tokenHash, hash));
  if (!session) throw new Error('Session expirée. Reconnectez-vous.');
  const user = readTable_('Users').find(item => item.id === session.userId);
  if (!user) throw new Error('Compte introuvable. Reconnectez-vous.');
  return user;
}

function publicUser_(user) {
  return { id: user.id, username: user.username, role: user.role, discordId: user.discordId };
}

function readTable_(name) {
  const sheet = getSheet_(name);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, 1, lastRow - 1, 2).getValues()
    .filter(row => row[1])
    .map(row => JSON.parse(row[1]));
}

function writeTable_(name, items) {
  const sheet = getSheet_(name);
  const rows = [TABLES_[name]].concat(items.map(item => [item.id, JSON.stringify(item)]));
  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
}

function getSheet_(name) {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('SPREADSHEET_ID n’est pas configuré.');
  const spreadsheet = SpreadsheetApp.openById(id);
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(name);
    sheet.appendRow(TABLES_[name]);
  }
  return sheet;
}

function withLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}

function hashPassword_(password) {
  const salt = Utilities.getUuid().replace(/-/g, '');
  let value = salt + ':' + password;
  for (let i = 0; i < PASSWORD_ROUNDS_; i++) value = digest_(value);
  return salt + ':' + value;
}

function verifyPassword_(stored, password) {
  const parts = String(stored).split(':');
  if (parts.length !== 2) return false;
  let value = parts[0] + ':' + password;
  for (let i = 0; i < PASSWORD_ROUNDS_; i++) value = digest_(value);
  return constantEqual_(parts[1], value);
}

function sessionHash_(token) {
  return secretDigest_(token);
}

function secretDigest_(value) {
  const secret = PropertiesService.getScriptProperties().getProperty('SESSION_SECRET');
  if (!secret) throw new Error('SESSION_SECRET n’est pas configuré.');
  const bytes = Utilities.computeHmacSha256Signature(String(value), secret);
  return Utilities.base64EncodeWebSafe(bytes);
}

function digest_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text)));
}

function constantEqual_(left, right) {
  left = String(left);
  right = String(right);
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) difference |= (left.charCodeAt(i % (left.length || 1)) || 0) ^ (right.charCodeAt(i % (right.length || 1)) || 0);
  return difference === 0;
}

function randomCode_() {
  let digits = '';
  while (digits.length < 6) digits += Utilities.getUuid().replace(/\D/g, '');
  return digits.slice(0, 6);
}

function cleanUsername_(value) {
  const username = typeof value === 'string' ? value.trim() : '';
  return /^[a-zA-Z0-9_.-]{3,32}$/.test(username) ? username : '';
}

function validatePassword_(value) {
  return typeof value === 'string' && value.length >= 12 && value.length <= 200 ? value : '';
}

function isRateLimited_(key, limit, seconds) {
  const cache = CacheService.getScriptCache();
  return Number(cache.get(key) || 0) >= limit;
}

function incrementRate_(key, seconds) {
  const cache = CacheService.getScriptCache();
  cache.put(key, String(Number(cache.get(key) || 0) + 1), seconds);
}

function clearRate_(key) {
  CacheService.getScriptCache().remove(key);
}

function runSafely_(callback) {
  try {
    return callback();
  } catch (error) {
    return { ok: false, error: error.message || 'Une erreur est survenue.' };
  }
}
