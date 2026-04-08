const express = require('express');
const cors = require('cors');
const wppconnect = require('@wppconnect-team/wppconnect');
const axios = require('axios');
const sqlite3 = require('sqlite3').verbose();
const { makeOptions } = require('@wppconnect-team/wppconnect/dist/api/helpers/decrypt');
const { useragentOverride } = require('@wppconnect-team/wppconnect/dist/config/WAuserAgente');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const OpenAI = require('openai');
const AnthropicSdk = require('@anthropic-ai/sdk');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Anthropic = AnthropicSdk.default || AnthropicSdk;

const app = express();
const PORT = process.env.PORT || 3001;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const SESSION_NAME = process.env.SESSION_NAME || 'wppconnect-session';
const isProd = process.env.NODE_ENV === 'production';
const fromElectronShell = process.env.GASPARZINHO_ELECTRON === '1';

app.use(
  cors({
    origin: fromElectronShell ? true : isProd ? FRONTEND_URL : true,
    credentials: true
  })
);
app.use(express.json({ limit: '30mb' }));

let client = null;
let isConnected = false;
let currentQr = null;
let currentStatus = 'DISCONNECTED';
/** Perfil da conta logada (nome, recado, foto); limpo ao desconectar. */
let hostProfileCache = null;
/** URL HTTPS da foto na CDN (para rota proxy se data URL nao puder ser gerada). */
let hostProfilePicCdnUrl = null;
const autoJobs = new Map();
const backendRoot = path.join(__dirname, '..');
const electronUserBase =
  process.env.GASPARZINHO_USER_DATA && String(process.env.GASPARZINHO_USER_DATA).trim()
    ? path.join(process.env.GASPARZINHO_USER_DATA, 'gasparzinho')
    : null;
const writableRoot = electronUserBase || backendRoot;
const uploadsDir = path.join(writableRoot, 'uploads');
const processedMessageIds = new Set();
const tokensDir = path.join(writableRoot, 'tokens');

const wppTokenStore = new wppconnect.tokenStore.FileTokenStore({ path: tokensDir });

const AI_PROVIDERS = ['openai', 'claude', 'gemini', 'grok', 'deepseek'];

const DEFAULT_MODELS = {
  openai: 'gpt-4o-mini',
  claude: 'claude-3-5-haiku-latest',
  gemini: 'gemini-1.5-flash',
  grok: 'grok-2-latest',
  deepseek: 'deepseek-chat'
};

const dataDir = path.join(writableRoot, 'data');
const dbPath = path.join(dataDir, 'app.db');
const STATE_KEY_AI_CONFIG = 'ai_config';
const STATE_KEY_AUTO_TARGETS = 'auto_target_chat_ids';
const STATE_KEY_AUTO_JOBS = 'auto_jobs';
let db = null;

function normalizeAllowedChatIds(ids) {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.map((id) => String(id).trim()).filter(Boolean))];
}

/** WhatsApp user id for matching group message author (e.g. 5511999999999@c.us or ...@lid) */
function normalizeGroupParticipantId(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  if (lower.includes('@')) return lower;
  const digits = s.replace(/\D/g, '');
  return digits ? `${digits}@c.us` : '';
}

const aiConfig = {
  enabled: false,
  provider: 'openai',
  respondInGroups: false,
  onlyListedChats: false,
  allowedChatIds: [],
  /** Em grupos, nao responder automaticamente a mensagens desses participantes (ids de usuario @c.us / @lid). */
  ignoredGroupSenderIds: [],
  systemPrompt:
    'Voce e um assistente para WhatsApp. Responda de forma curta, educada e objetiva em portugues brasileiro.',
  modelByProvider: { ...DEFAULT_MODELS },
  apiKeys: {
    openai: '',
    claude: '',
    gemini: '',
    grok: '',
    deepseek: ''
  }
};

const appPreferences = {
  autoTargetChatIds: []
};

function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) return reject(err);
      return resolve(this);
    });
  });
}

function dbGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      return resolve(row || null);
    });
  });
}

function normalizeChatIdList(ids) {
  return normalizeAllowedChatIds(ids);
}

async function writeStateJson(key, value) {
  const raw = JSON.stringify(value ?? null);
  await dbRun(
    'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, raw]
  );
}

async function readStateJson(key, fallbackValue) {
  const row = await dbGet('SELECT value FROM app_state WHERE key = ?', [key]);
  if (!row || typeof row.value !== 'string') return fallbackValue;
  try {
    return JSON.parse(row.value);
  } catch (_err) {
    return fallbackValue;
  }
}

async function persistAiConfig() {
  await writeStateJson(STATE_KEY_AI_CONFIG, {
    enabled: aiConfig.enabled,
    provider: aiConfig.provider,
    respondInGroups: aiConfig.respondInGroups,
    onlyListedChats: aiConfig.onlyListedChats,
    allowedChatIds: normalizeAllowedChatIds(aiConfig.allowedChatIds),
    ignoredGroupSenderIds: normalizeAllowedChatIds(aiConfig.ignoredGroupSenderIds),
    systemPrompt: aiConfig.systemPrompt,
    modelByProvider: aiConfig.modelByProvider,
    apiKeys: getApiKeysPayload()
  });
}

async function persistAutoTargetChatIds() {
  await writeStateJson(STATE_KEY_AUTO_TARGETS, normalizeChatIdList(appPreferences.autoTargetChatIds));
}

function normalizeAutoJobPayload(raw) {
  const payload = raw && typeof raw === 'object' ? raw : {};
  const out = {
    type: typeof payload.type === 'string' ? payload.type : 'text',
    text: typeof payload.text === 'string' ? payload.text : '',
    mediaUrl: typeof payload.mediaUrl === 'string' ? payload.mediaUrl : '',
    fileName: typeof payload.fileName === 'string' ? payload.fileName : '',
    caption: typeof payload.caption === 'string' ? payload.caption : '',
    groupName: typeof payload.groupName === 'string' ? payload.groupName : ''
  };
  return out;
}

function getPersistableAutoJobs() {
  return Array.from(autoJobs.entries()).map(([chatId, job]) => ({
    chatId,
    intervalSeconds: Number(job.intervalSeconds) || 60,
    payload: normalizeAutoJobPayload(job.payload)
  }));
}

async function persistAutoJobs() {
  await writeStateJson(STATE_KEY_AUTO_JOBS, getPersistableAutoJobs());
}

async function clearPersistedAutoJobs() {
  await dbRun('DELETE FROM app_state WHERE key = ?', [STATE_KEY_AUTO_JOBS]);
}

function applyPersistedAiConfig(payload) {
  if (!payload || typeof payload !== 'object') return;
  const provider = normalizeProviderAlias(payload.provider);
  if (AI_PROVIDERS.includes(provider)) aiConfig.provider = provider;
  if (typeof payload.enabled === 'boolean') aiConfig.enabled = payload.enabled;
  if (typeof payload.respondInGroups === 'boolean') aiConfig.respondInGroups = payload.respondInGroups;
  if (typeof payload.onlyListedChats === 'boolean') aiConfig.onlyListedChats = payload.onlyListedChats;
  if (typeof payload.systemPrompt === 'string' && payload.systemPrompt.trim()) {
    aiConfig.systemPrompt = payload.systemPrompt.trim();
  }
  if (Array.isArray(payload.allowedChatIds)) {
    aiConfig.allowedChatIds = normalizeAllowedChatIds(payload.allowedChatIds);
  }
  if (Array.isArray(payload.ignoredGroupSenderIds)) {
    aiConfig.ignoredGroupSenderIds = normalizeAllowedChatIds(payload.ignoredGroupSenderIds);
  }
  if (payload.modelByProvider && typeof payload.modelByProvider === 'object') {
    AI_PROVIDERS.forEach((p) => {
      if (typeof payload.modelByProvider[p] === 'string' && payload.modelByProvider[p].trim()) {
        aiConfig.modelByProvider[p] = payload.modelByProvider[p].trim();
      }
    });
  }
  if (payload.apiKeys && typeof payload.apiKeys === 'object') {
    AI_PROVIDERS.forEach((p) => {
      if (typeof payload.apiKeys[p] === 'string') {
        aiConfig.apiKeys[p] = payload.apiKeys[p].trim();
      }
    });
  }
}

async function initPersistence() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  db = await new Promise((resolve, reject) => {
    let instance = null;
    instance = new sqlite3.Database(dbPath, (err) => {
      if (err) return reject(err);
      return resolve(instance);
    });
  });
  await dbRun('CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const persistedAi = await readStateJson(STATE_KEY_AI_CONFIG, null);
  const persistedTargets = await readStateJson(STATE_KEY_AUTO_TARGETS, []);
  applyPersistedAiConfig(persistedAi);
  appPreferences.autoTargetChatIds = normalizeChatIdList(persistedTargets);
}

function getApiKeysPayload() {
  const out = {};
  AI_PROVIDERS.forEach((provider) => {
    out[provider] = aiConfig.apiKeys[provider] || '';
  });
  return out;
}

function getApiKeyStatusPayload() {
  const out = {};
  AI_PROVIDERS.forEach((provider) => {
    out[provider] = Boolean(aiConfig.apiKeys[provider]);
  });
  return out;
}

function getAiConfigResponsePayload() {
  return {
    enabled: aiConfig.enabled,
    provider: aiConfig.provider,
    respondInGroups: aiConfig.respondInGroups,
    onlyListedChats: aiConfig.onlyListedChats,
    allowedChatIds: normalizeAllowedChatIds(aiConfig.allowedChatIds),
    ignoredGroupSenderIds: normalizeAllowedChatIds(aiConfig.ignoredGroupSenderIds),
    systemPrompt: aiConfig.systemPrompt,
    modelByProvider: aiConfig.modelByProvider,
    apiKeys: getApiKeysPayload(),
    hasApiKeyByProvider: getApiKeyStatusPayload()
  };
}

function normalizeProviderAlias(provider) {
  if (provider === 'anthropic') return 'claude';
  return provider;
}

const typingSimulatorConfig = {
  enabled: false,
  durationMs: 4000,
  applyToOutgoing: true,
  applyToAiReplies: true
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampTypingDurationMs(value) {
  const n = Number(value);
  if (Number.isNaN(n)) return 4000;
  return Math.max(1500, Math.min(n, 120000));
}

async function withTypingSimulation(chatId, fn) {
  if (!typingSimulatorConfig.enabled || !typingSimulatorConfig.applyToOutgoing) {
    return fn();
  }
  const ms = clampTypingDurationMs(typingSimulatorConfig.durationMs);
  await client.startTyping(chatId, ms + 5000);
  await sleep(ms);
  try {
    return await fn();
  } finally {
    await client.stopTyping(chatId).catch(() => {});
  }
}

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
if (!fs.existsSync(tokensDir)) {
  fs.mkdirSync(tokensDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const extension = path.extname(file.originalname || '');
    const baseName = path.basename(file.originalname || 'arquivo', extension).replace(/\s+/g, '_');
    cb(null, `${Date.now()}-${baseName}${extension}`);
  }
});

const upload = multer({ storage });

function normalizeChatId(chatId) {
  if (!chatId || typeof chatId !== 'string') {
    throw new Error('chatId invalido.');
  }
  return chatId.trim();
}

function pickProfilePicUrl(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const raw = (v) => (typeof v === 'string' ? v.trim() : '');

  function classify(u) {
    if (!u) return { kind: 'none', value: '' };
    if (u.startsWith('data:')) return { kind: 'data', value: u };
    const compact = u.replace(/\s/g, '');
    if (compact.length >= 48 && /^[A-Za-z0-9+/=]+$/.test(compact)) {
      return { kind: 'data', value: `data:image/jpeg;base64,${compact}` };
    }
    if (/^https?:\/\//i.test(u)) return { kind: 'http', value: u };
    return { kind: 'other', value: u };
  }

  // URLs da CDN (eurl) costumam falhar no <img> do painel (403 / sem cookie). Preferir img/imgFull em base64.
  const keys = ['imgFull', 'img', 'eurl'];
  for (const k of keys) {
    const { kind, value } = classify(raw(obj[k]));
    if (kind === 'data' && value) return value;
  }
  for (const k of keys) {
    const { kind, value } = classify(raw(obj[k]));
    if (kind === 'http' && value) return value;
  }
  for (const k of keys) {
    const v = raw(obj[k]);
    if (v) return v;
  }
  return '';
}

/** Baixa a imagem no contexto da aba do WhatsApp Web (cookies / mesma sessao) e devolve data URL para o frontend. */
async function waFetchImageAsDataUrl(imageUrl) {
  if (!client || !imageUrl || !/^https?:\/\//i.test(imageUrl)) return '';
  const page = client.page || client.waPage;
  if (!page || (typeof page.isClosed === 'function' && page.isClosed())) return '';
  try {
    const dataUrl = await page.evaluate(async (url) => {
      function blobToData(blob) {
        return new Promise((resolve) => {
          const fr = new FileReader();
          fr.onloadend = () => resolve(String(fr.result || ''));
          fr.readAsDataURL(blob);
        });
      }
      async function viaFetch(u) {
        try {
          const res = await fetch(u, { credentials: 'include' });
          if (!res.ok) return '';
          return await blobToData(await res.blob());
        } catch {
          return '';
        }
      }
      function viaXHR(u) {
        return new Promise((resolve) => {
          try {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', u, true);
            xhr.responseType = 'blob';
            xhr.withCredentials = true;
            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
                blobToData(xhr.response).then(resolve);
              } else resolve('');
            };
            xhr.onerror = () => resolve('');
            xhr.send();
          } catch {
            resolve('');
          }
        });
      }
      const urls = [url, url.replace(/^http:\/\//i, 'https://')];
      for (const u of urls) {
        if (!u) continue;
        let out = await viaFetch(u);
        if (out) return out;
        out = await viaXHR(u);
        if (out) return out;
      }
      return '';
    }, imageUrl);
    return typeof dataUrl === 'string' && dataUrl.startsWith('data:') ? dataUrl : '';
  } catch {
    return '';
  }
}

/** Baixa URL da CDN no Node com User-Agent/origin do WhatsApp Web (mesmo esquema do WPPConnect). */
async function downloadWaCdnAsDataUrl(imageUrl) {
  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return '';
  const load = async (url) => {
    try {
      const res = await axios.get(url, {
        ...makeOptions(useragentOverride, 'arraybuffer'),
        maxRedirects: 12,
        timeout: 35000,
        maxContentLength: 25 * 1024 * 1024
      });
      if (res.status < 200 || res.status >= 300 || !res.data) return '';
      const buf = Buffer.from(res.data);
      if (buf.length < 12) return '';
      const ct = String(res.headers['content-type'] || 'image/jpeg').split(';')[0].trim();
      const safe = /^image\/[a-z0-9.+-]+$/i.test(ct) ? ct : 'image/jpeg';
      return `data:${safe};base64,${buf.toString('base64')}`;
    } catch {
      return '';
    }
  };
  let out = await load(imageUrl);
  if (out) return out;
  return load(imageUrl.replace(/^http:\/\//i, 'https://'));
}

async function fetchHostProfileThumbForHost(host) {
  const candidates = [];
  const pushWid = (w) => {
    const s =
      w && typeof w === 'object'
        ? w._serialized || (w.user && w.server ? `${w.user}@${w.server}` : '')
        : '';
    const t = String(s).trim();
    if (t && !candidates.includes(t)) candidates.push(t);
  };
  pushWid(host?.me);
  pushWid(host?.wid);

  for (const chatId of candidates) {
    try {
      const pic = await client.getProfilePicFromServer(chatId);
      if (pic && typeof pic === 'object' && (pic.eurl || pic.img || pic.imgFull)) return pic;
    } catch (_) {
      /* tenta proximo id */
    }
  }
  for (const chatId of candidates) {
    try {
      const c = await client.getContact(chatId);
      const o = c?.profilePicThumbObj;
      if (o && typeof o === 'object' && (o.eurl || o.img || o.imgFull)) return o;
    } catch (_) {
      /* ignore */
    }
  }
  for (const chatId of candidates) {
    try {
      const chat = await client.getChatById(chatId);
      const o = chat?.contact?.profilePicThumbObj;
      if (o && typeof o === 'object' && (o.eurl || o.img || o.imgFull)) return o;
    } catch (_) {
      /* ignore */
    }
  }
  return null;
}

async function enrichWithProfilePics(rows, batchSize = 8) {
  const out = [];
  for (let i = 0; i < rows.length; i += batchSize) {
    const slice = rows.slice(i, i + batchSize);
    const batch = await Promise.all(
      slice.map(async (row) => {
        if (row.profilePicUrl) return row;
        try {
          const pic = await client.getProfilePicFromServer(row.id);
          const url = pickProfilePicUrl(pic);
          return url ? { ...row, profilePicUrl: url } : row;
        } catch (_err) {
          return row;
        }
      })
    );
    out.push(...batch);
  }
  return out;
}

async function getNormalizedChats() {
  if (!client || !isConnected) {
    throw new Error('WhatsApp ainda nao esta conectado.');
  }

  const chats = await client.getAllChats();
  const normalized = chats
    .filter((chat) => !chat.isReadOnly)
    .map((chat) => {
      const id = String(chat.id?._serialized || chat.id || '').trim();
      const profilePicUrl = pickProfilePicUrl(chat.contact?.profilePicThumbObj) || '';
      return {
        id,
        name: chat.formattedTitle || chat.name || chat.contact?.name || chat.contact?.pushname || 'Sem nome',
        isGroup: Boolean(chat.isGroup),
        profilePicUrl
      };
    })
    .filter((chat) => chat.id);

  return enrichWithProfilePics(normalized, 10);
}

function normalizeParticipantFromContact(contact) {
  const idRaw =
    contact?.id?._serialized ||
    (contact?.id?.user && contact?.id?.server ? `${contact.id.user}@${contact.id.server}` : '') ||
    contact?.id?.user ||
    contact?.id ||
    '';
  const id = String(idRaw || '').trim();
  if (!id) return null;
  const name =
    contact?.name ||
    contact?.pushname ||
    contact?.formattedName ||
    contact?.shortName ||
    id.split('@')[0];
  const profilePicUrl = pickProfilePicUrl(contact?.profilePicThumbObj);
  return { id, name, profilePicUrl };
}

function trimMediaUrl(payload) {
  const v = payload?.mediaUrl;
  if (v == null) return '';
  return String(v).trim();
}

function toWhatsAppMediaSource(trimmed) {
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:/i.test(trimmed)) return trimmed;
  if (/^file:\/\//i.test(trimmed)) return trimmed;

  let abs = path.isAbsolute(trimmed) ? trimmed : path.resolve(trimmed);
  abs = path.normalize(abs);
  if (!fs.existsSync(abs)) {
    throw new Error(
      'Arquivo nao encontrado neste computador (servidor). Use o botao "Escolher arquivo" para enviar de novo ou confira o caminho.'
    );
  }
  const forward = abs.replace(/\\/g, '/');
  if (/^[a-zA-Z]:\//.test(forward)) {
    return `file:///${forward}`;
  }
  return `file://${forward}`;
}

async function resolveTargetChatId(payload) {
  if (payload.chatId && payload.chatId.trim()) {
    return normalizeChatId(payload.chatId);
  }

  if (!payload.groupName || typeof payload.groupName !== 'string' || !payload.groupName.trim()) {
    throw new Error('Informe chatId ou groupName para enviar mensagem.');
  }

  const groupNameTerm = payload.groupName.trim().toLowerCase();
  const chats = await getNormalizedChats();
  const groups = chats.filter((chat) => chat.isGroup);

  const exact = groups.filter((group) => group.name.toLowerCase() === groupNameTerm);
  if (exact.length === 1) return exact[0].id;
  if (exact.length > 1) {
    throw new Error('Existe mais de um grupo com esse nome exato. Use chatId para evitar ambiguidade.');
  }

  const partial = groups.filter((group) => group.name.toLowerCase().includes(groupNameTerm));
  if (partial.length === 1) return partial[0].id;
  if (partial.length === 0) {
    throw new Error('Grupo nao encontrado pelo nome informado.');
  }

  throw new Error('Foram encontrados varios grupos parecidos. Seja mais especifico ou use chatId.');
}

async function sendMessageByType(payload) {
  if (!client || !isConnected) {
    throw new Error('WhatsApp ainda nao esta conectado.');
  }

  const { type, text, fileName, caption } = payload;
  const mediaRef = trimMediaUrl(payload);
  const targetId = await resolveTargetChatId(payload);

  const runSend = async () => {
    switch (type) {
      case 'text':
        if (!text) throw new Error('Texto obrigatorio para type=text.');
        return client.sendText(targetId, text);

      case 'image':
        if (!mediaRef) {
          throw new Error(
            'Para enviar imagem: use o botao para escolher arquivo no PC ou cole URL/caminho no campo de midia.'
          );
        }
        return client.sendImage(targetId, toWhatsAppMediaSource(mediaRef), fileName || 'imagem', caption || '');

      case 'video':
        if (!mediaRef) {
          throw new Error(
            'Para enviar video: use o botao para escolher arquivo no PC ou cole URL/caminho no campo de midia.'
          );
        }
        return client.sendFile(targetId, toWhatsAppMediaSource(mediaRef), fileName || 'video.mp4', caption || '');

      case 'audio':
        if (!mediaRef) {
          throw new Error(
            'Para enviar audio: use o botao para escolher arquivo no PC ou cole URL/caminho no campo de midia.'
          );
        }
        return client.sendPtt(targetId, toWhatsAppMediaSource(mediaRef));

      case 'file':
        if (!mediaRef) {
          throw new Error(
            'Para enviar arquivo: use o botao para escolher no PC ou cole URL/caminho no campo de midia.'
          );
        }
        return client.sendFile(targetId, toWhatsAppMediaSource(mediaRef), fileName || 'arquivo', caption || '');

      case 'sticker':
        if (!mediaRef) {
          throw new Error(
            'Para enviar sticker: use o botao para escolher imagem no PC ou cole URL/caminho no campo de midia.'
          );
        }
        return client.sendImageAsSticker(targetId, toWhatsAppMediaSource(mediaRef));

      default:
        throw new Error('Tipo de mensagem nao suportado.');
    }
  };

  return withTypingSimulation(targetId, runSend);
}

function trimAssistantReply(content) {
  if (!content) return 'Nao consegui gerar resposta agora.';
  const sanitized = String(content).trim();
  if (!sanitized) return 'Nao consegui gerar resposta agora.';
  return sanitized.length > 3500 ? `${sanitized.slice(0, 3497)}...` : sanitized;
}

function getActiveAiCredentials() {
  const provider = normalizeProviderAlias(aiConfig.provider);
  if (!AI_PROVIDERS.includes(provider)) {
    throw new Error('Provedor de IA invalido.');
  }
  const apiKey = aiConfig.apiKeys[provider];
  const model = aiConfig.modelByProvider[provider] || DEFAULT_MODELS[provider];
  if (!apiKey) {
    throw new Error(`API key nao configurada para o provedor ${provider}.`);
  }
  return { provider, apiKey, model };
}

async function callOpenAI({ apiKey, model, systemPrompt, userText }) {
  const openai = new OpenAI({
    apiKey,
    timeout: 30000,
    maxRetries: 2
  });

  const data = await openai.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userText }
    ],
    temperature: 0.4
  });

  return data?.choices?.[0]?.message?.content || '';
}

async function callClaude({ apiKey, model, systemPrompt, userText }) {
  const anthropic = new Anthropic({
    apiKey,
    timeout: 30000,
    maxRetries: 2
  });
  const data = await anthropic.messages.create({
    model,
    max_tokens: 400,
    system: systemPrompt,
    messages: [{ role: 'user', content: userText }]
  });
  const block = Array.isArray(data?.content) ? data.content.find((c) => c.type === 'text') : null;
  return block?.text || '';
}

async function callGemini({ apiKey, model, systemPrompt, userText }) {
  const genAI = new GoogleGenerativeAI(apiKey);
  const gm = genAI.getGenerativeModel({
    model,
    systemInstruction: systemPrompt
  });
  const response = await gm.generateContent(userText);
  return response?.response?.text?.() || '';
}

async function callGrok({ apiKey, model, systemPrompt, userText }) {
  const xai = new OpenAI({
    apiKey,
    baseURL: 'https://api.x.ai/v1',
    timeout: 30000,
    maxRetries: 2
  });
  const data = await xai.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userText }
    ],
    temperature: 0.4
  });
  return data?.choices?.[0]?.message?.content || '';
}

async function callDeepSeek({ apiKey, model, systemPrompt, userText }) {
  const deepseek = new OpenAI({
    apiKey,
    baseURL: 'https://api.deepseek.com',
    timeout: 30000,
    maxRetries: 2
  });
  const data = await deepseek.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userText }
    ],
    temperature: 0.4
  });
  return data?.choices?.[0]?.message?.content || '';
}

async function generateAiReply(userText) {
  const { provider, apiKey, model } = getActiveAiCredentials();
  const payload = { apiKey, model, systemPrompt: aiConfig.systemPrompt, userText };
  switch (provider) {
    case 'openai':
      return trimAssistantReply(await callOpenAI(payload));
    case 'claude':
      return trimAssistantReply(await callClaude(payload));
    case 'gemini':
      return trimAssistantReply(await callGemini(payload));
    case 'grok':
      return trimAssistantReply(await callGrok(payload));
    case 'deepseek':
      return trimAssistantReply(await callDeepSeek(payload));
    default:
      throw new Error('Provedor de IA nao suportado.');
  }
}

async function handleIncomingMessage(message) {
  try {
    if (!aiConfig.enabled) return;
    if (!message) return;
    if (message.fromMe) return;

    const chatId = String(message.from || message.chatId || '').trim();
    if (!chatId) return;

    if (aiConfig.onlyListedChats) {
      const allowed = new Set(normalizeAllowedChatIds(aiConfig.allowedChatIds));
      if (allowed.size === 0) return;
      if (!allowed.has(chatId)) return;
    } else if (message.isGroupMsg && !aiConfig.respondInGroups) {
      return;
    }

    if (message.isGroupMsg) {
      const ignoreList = normalizeAllowedChatIds(aiConfig.ignoredGroupSenderIds)
        .map(normalizeGroupParticipantId)
        .filter(Boolean);
      if (ignoreList.length > 0) {
        const authorRaw =
          message.author ||
          (message.sender && (message.sender.id?._serialized || message.sender.id)) ||
          '';
        const norm = normalizeGroupParticipantId(authorRaw);
        if (
          norm &&
          ignoreList.some((ign) => ign === norm || ign.split('@')[0] === norm.split('@')[0])
        ) {
          return;
        }
      }
    }

    const messageId = message.id?._serialized || message.id || '';
    if (messageId && processedMessageIds.has(messageId)) return;
    if (messageId) {
      processedMessageIds.add(messageId);
      setTimeout(() => processedMessageIds.delete(messageId), 10 * 60 * 1000);
    }

    const incomingText = (message.body || message.caption || '').trim();
    if (!incomingText) return;

    const useTyping =
      typingSimulatorConfig.enabled && typingSimulatorConfig.applyToAiReplies;
    const minMs = clampTypingDurationMs(typingSimulatorConfig.durationMs);

    if (useTyping) {
      await client.startTyping(chatId, minMs + 90000);
    }

    const startedAt = Date.now();
    const reply = await generateAiReply(incomingText);
    if (!reply) {
      if (useTyping) await client.stopTyping(chatId).catch(() => {});
      return;
    }

    if (useTyping) {
      const elapsed = Date.now() - startedAt;
      if (elapsed < minMs) await sleep(minMs - elapsed);
    }

    await client.sendText(chatId, reply);
    if (useTyping) await client.stopTyping(chatId).catch(() => {});
  } catch (error) {
    console.error('[AI AUTO REPLY]', error.message);
  }
}

async function refreshHostProfileCache() {
  if (!client || !isConnected) {
    hostProfileCache = null;
    hostProfilePicCdnUrl = null;
    return;
  }
  try {
    const host = await client.getHostDevice();
    const wid =
      host?.me?._serialized ||
      (host?.me?.user && host?.me?.server ? `${host.me.user}@${host.me.server}` : '') ||
      host?.wid?._serialized ||
      '';
    const [name, statusText, picRaw] = await Promise.all([
      client.getProfileName().catch(() => ''),
      client.getProfileStatus().catch(() => ''),
      fetchHostProfileThumbForHost(host)
    ]);
    const pushname = String(host?.pushname || '').trim();
    const displayName =
      String(name || pushname || '').trim() || (wid ? wid.split('@')[0] : '') || 'Conta WhatsApp';

    let cdn = '';
    if (picRaw && typeof picRaw === 'object') {
      for (const k of ['eurl', 'imgFull', 'img']) {
        const v = String(picRaw[k] || '').trim();
        if (/^https?:\/\//i.test(v)) {
          cdn = v;
          break;
        }
      }
    }

    let photoUrl = pickProfilePicUrl(picRaw);
    hostProfilePicCdnUrl = null;

    if (photoUrl && /^https?:\/\//i.test(photoUrl)) {
      let inlined = await waFetchImageAsDataUrl(photoUrl);
      if (!inlined) inlined = await downloadWaCdnAsDataUrl(photoUrl);
      if (inlined) {
        photoUrl = inlined;
      } else {
        photoUrl = '';
      }
    }

    const photoNeedsProxy = Boolean(!photoUrl && cdn);
    if (photoNeedsProxy) {
      hostProfilePicCdnUrl = cdn;
    }

    hostProfileCache = {
      wid,
      name: displayName,
      status: String(statusText || '').trim(),
      photoUrl,
      photoNeedsProxy
    };
  } catch (err) {
    console.error('[host profile]', err.message);
    hostProfilePicCdnUrl = null;
    hostProfileCache = {
      wid: '',
      name: 'Conta WhatsApp',
      status: '',
      photoUrl: '',
      photoNeedsProxy: false
    };
  }
}

async function startSession() {
  if (client) return;

  currentStatus = 'STARTING';
  isConnected = false;
  currentQr = null;
  hostProfileCache = null;
  hostProfilePicCdnUrl = null;

  client = await wppconnect.create({
    session: SESSION_NAME,
    tokenStore: wppTokenStore,
    catchQR: (base64Qrimg) => {
      currentQr = base64Qrimg;
      currentStatus = 'QRCODE';
    },
    statusFind: (statusSession) => {
      currentStatus = statusSession || currentStatus;
    },
    autoClose: 0
  });

  client.onStateChange((state) => {
    const safeState = state || 'UNKNOWN';
    currentStatus = safeState;
    isConnected = safeState === 'CONNECTED';
    if (isConnected) {
      currentQr = null;
      refreshHostProfileCache().catch((e) => console.error('[host profile]', e.message));
    } else {
      hostProfileCache = null;
      hostProfilePicCdnUrl = null;
    }

    if (['CONFLICT', 'UNPAIRED', 'UNPAIRED_IDLE'].includes(safeState)) {
      client.useHere();
    }
  });

  client.onStreamChange((stream) => {
    currentStatus = `STREAM_${stream}`;
  });
  client.onMessage(handleIncomingMessage);

  currentStatus = 'WAITING_QR_SCAN';
}

async function stopAllAutoJobs(options = {}) {
  const { persist = false } = options;
  autoJobs.forEach((job) => clearInterval(job.timerId));
  autoJobs.clear();
  if (persist) {
    await persistAutoJobs();
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'wppconnect-backend' });
});

app.post('/api/session/start', async (_req, res) => {
  try {
    await startSession();
    if (isConnected && client) {
      await refreshHostProfileCache();
    }
    res.json({
      ok: true,
      status: currentStatus,
      qrCode: currentQr,
      connected: isConnected,
      me: hostProfileCache
    });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.get('/api/session/status', async (_req, res) => {
  try {
    if (isConnected && client && !hostProfileCache) {
      await refreshHostProfileCache();
    }
    if (!isConnected) {
      hostProfileCache = null;
      hostProfilePicCdnUrl = null;
    }
  } catch (err) {
    console.error('[session/status profile]', err.message);
  }
  res.json({
    ok: true,
    connected: isConnected,
    status: currentStatus,
    qrCode: currentQr,
    me: isConnected ? hostProfileCache : null
  });
});

app.get('/api/session/me/wa-profile-pic', async (_req, res) => {
  if (!client || !isConnected || !hostProfilePicCdnUrl) {
    return res.status(404).end();
  }
  try {
    const r = await axios.get(hostProfilePicCdnUrl, {
      ...makeOptions(useragentOverride, 'arraybuffer'),
      maxRedirects: 12,
      timeout: 35000,
      maxContentLength: 25 * 1024 * 1024
    });
    if (r.status < 200 || r.status >= 300 || !r.data) {
      return res.status(502).end();
    }
    const ct = String(r.headers['content-type'] || 'image/jpeg').split(';')[0].trim();
    res.set('Content-Type', /^image\/[a-z0-9.+-]+$/i.test(ct) ? ct : 'image/jpeg');
    res.set('Cache-Control', 'private, max-age=120');
    return res.send(Buffer.from(r.data));
  } catch {
    return res.status(502).end();
  }
});

app.get('/api/chats', async (_req, res) => {
  try {
    const normalized = await getNormalizedChats();
    res.json({ ok: true, chats: normalized });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.get('/api/groups/:chatId/participants', async (req, res) => {
  try {
    if (!client || !isConnected) {
      return res.status(400).json({ ok: false, error: 'WhatsApp ainda nao esta conectado.' });
    }
    const chatId = normalizeChatId(req.params.chatId || '');
    if (!chatId.endsWith('@g.us')) {
      return res.status(400).json({ ok: false, error: 'chatId informado nao e de grupo.' });
    }

    const members = await client.getGroupMembers(chatId);
    const participants = [...new Map(
      (Array.isArray(members) ? members : [])
        .map(normalizeParticipantFromContact)
        .filter(Boolean)
        .map((p) => [p.id, p])
    ).values()];
    participants.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    const withPics = await enrichWithProfilePics(participants, 6);

    res.json({ ok: true, participants: withPics });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.post('/api/files/upload', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, error: 'Nenhum arquivo enviado.' });
    }

    let absolutePath = req.file.path ? path.resolve(req.file.path) : '';
    if (!absolutePath && req.file.filename) {
      absolutePath = path.resolve(uploadsDir, req.file.filename);
    }
    if (!absolutePath || !fs.existsSync(absolutePath)) {
      return res.status(500).json({ ok: false, error: 'Falha ao salvar arquivo no servidor.' });
    }

    res.json({
      ok: true,
      mediaUrl: absolutePath,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype
    });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.get('/api/ai/config', (_req, res) => {
  res.json({
    ok: true,
    config: getAiConfigResponsePayload()
  });
});

app.post('/api/ai/config', async (req, res) => {
  try {
    const {
      enabled,
      provider,
      respondInGroups,
      onlyListedChats,
      allowedChatIds,
      ignoredGroupSenderIds,
      systemPrompt,
      modelByProvider,
      apiKeys
    } = req.body || {};
    const validProviders = [...AI_PROVIDERS];

    if (typeof enabled === 'boolean') aiConfig.enabled = enabled;
    if (typeof respondInGroups === 'boolean') aiConfig.respondInGroups = respondInGroups;
    if (typeof onlyListedChats === 'boolean') aiConfig.onlyListedChats = onlyListedChats;
    if (Array.isArray(allowedChatIds)) {
      aiConfig.allowedChatIds = normalizeAllowedChatIds(allowedChatIds);
    }
    if (Array.isArray(ignoredGroupSenderIds)) {
      aiConfig.ignoredGroupSenderIds = normalizeAllowedChatIds(ignoredGroupSenderIds);
    }
    if (typeof systemPrompt === 'string' && systemPrompt.trim()) aiConfig.systemPrompt = systemPrompt.trim();
    const normalizedProvider = normalizeProviderAlias(provider);
    if (normalizedProvider && validProviders.includes(normalizedProvider)) aiConfig.provider = normalizedProvider;

    if (modelByProvider && typeof modelByProvider === 'object') {
      validProviders.forEach((p) => {
        if (typeof modelByProvider[p] === 'string' && modelByProvider[p].trim()) {
          aiConfig.modelByProvider[p] = modelByProvider[p].trim();
        }
      });
      if (typeof modelByProvider.anthropic === 'string' && modelByProvider.anthropic.trim()) {
        aiConfig.modelByProvider.claude = modelByProvider.anthropic.trim();
      }
    }

    if (apiKeys && typeof apiKeys === 'object') {
      validProviders.forEach((p) => {
        if (typeof apiKeys[p] === 'string') {
          aiConfig.apiKeys[p] = apiKeys[p].trim();
        }
      });
      if (typeof apiKeys.anthropic === 'string') {
        aiConfig.apiKeys.claude = apiKeys.anthropic.trim();
      }
    }

    await persistAiConfig();

    res.json({
      ok: true,
      message: 'Configuracao de IA atualizada.',
      config: getAiConfigResponsePayload()
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.delete('/api/ai/config/allowed-chat/:id', async (req, res) => {
  try {
    const id = normalizeChatId(req.params.id || '');
    aiConfig.allowedChatIds = normalizeAllowedChatIds(aiConfig.allowedChatIds).filter((x) => x !== id);
    await persistAiConfig();
    res.json({
      ok: true,
      message: 'Chat removido da lista permitida.',
      removedId: id,
      config: getAiConfigResponsePayload()
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.delete('/api/ai/config/ignored-sender/:id', async (req, res) => {
  try {
    const id = normalizeChatId(req.params.id || '');
    aiConfig.ignoredGroupSenderIds = normalizeAllowedChatIds(aiConfig.ignoredGroupSenderIds).filter((x) => x !== id);
    await persistAiConfig();
    res.json({
      ok: true,
      message: 'Pessoa removida da lista de ignorados.',
      removedId: id,
      config: getAiConfigResponsePayload()
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.get('/api/preferences', (_req, res) => {
  res.json({
    ok: true,
    preferences: {
      autoTargetChatIds: normalizeChatIdList(appPreferences.autoTargetChatIds)
    }
  });
});

app.post('/api/preferences', async (req, res) => {
  try {
    const nextIds = normalizeChatIdList(req.body?.autoTargetChatIds);
    appPreferences.autoTargetChatIds = nextIds;
    await persistAutoTargetChatIds();
    res.json({
      ok: true,
      preferences: {
        autoTargetChatIds: nextIds
      }
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.get('/api/typing-simulator/config', (_req, res) => {
  res.json({
    ok: true,
    config: {
      enabled: typingSimulatorConfig.enabled,
      durationMs: typingSimulatorConfig.durationMs,
      applyToOutgoing: typingSimulatorConfig.applyToOutgoing,
      applyToAiReplies: typingSimulatorConfig.applyToAiReplies
    }
  });
});

app.post('/api/typing-simulator/config', (req, res) => {
  try {
    const { enabled, durationMs, durationSeconds, applyToOutgoing, applyToAiReplies } = req.body || {};

    if (typeof enabled === 'boolean') typingSimulatorConfig.enabled = enabled;
    if (typeof applyToOutgoing === 'boolean') typingSimulatorConfig.applyToOutgoing = applyToOutgoing;
    if (typeof applyToAiReplies === 'boolean') typingSimulatorConfig.applyToAiReplies = applyToAiReplies;

    if (durationSeconds !== undefined && durationSeconds !== null) {
      const sec = Number(durationSeconds);
      if (!Number.isNaN(sec)) {
        typingSimulatorConfig.durationMs = clampTypingDurationMs(sec * 1000);
      }
    } else if (durationMs !== undefined && durationMs !== null) {
      const ms = Number(durationMs);
      if (!Number.isNaN(ms)) {
        typingSimulatorConfig.durationMs = clampTypingDurationMs(ms);
      }
    }

    res.json({
      ok: true,
      message: 'Simulador de digitando atualizado.',
      config: {
        enabled: typingSimulatorConfig.enabled,
        durationMs: typingSimulatorConfig.durationMs,
        applyToOutgoing: typingSimulatorConfig.applyToOutgoing,
        applyToAiReplies: typingSimulatorConfig.applyToAiReplies
      }
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/api/messages/send', async (req, res) => {
  try {
    const result = await sendMessageByType(req.body);
    res.json({ ok: true, result });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

async function startAutoJobForTarget(targetId, basePayload, intervalSeconds, options = {}) {
  const { persist = true } = options;
  const intervalMs = Number(intervalSeconds) * 1000;
  if (Number.isNaN(intervalMs) || intervalMs < 1000) {
    throw new Error('intervalSeconds deve ser um numero >= 1.');
  }
  const normalizedPayload = normalizeAutoJobPayload(basePayload);
  const payload = { ...normalizedPayload, chatId: targetId, groupName: '' };
  if (autoJobs.has(targetId)) {
    clearInterval(autoJobs.get(targetId).timerId);
  }
  const timerId = setInterval(async () => {
    try {
      await sendMessageByType(payload);
    } catch (error) {
      console.error(`[AUTO ${targetId}]`, error.message);
    }
  }, intervalMs);
  autoJobs.set(targetId, {
    timerId,
    payload,
    intervalSeconds: Number(intervalSeconds)
  });
  if (persist) {
    await persistAutoJobs();
  }
}

async function restorePersistedAutoJobs() {
  const persisted = await readStateJson(STATE_KEY_AUTO_JOBS, []);
  if (!Array.isArray(persisted) || persisted.length === 0) return;
  let restored = 0;
  for (const item of persisted) {
    const chatId = typeof item?.chatId === 'string' ? item.chatId.trim() : '';
    const intervalSeconds = Number(item?.intervalSeconds);
    if (!chatId || Number.isNaN(intervalSeconds) || intervalSeconds < 1) continue;
    try {
      await startAutoJobForTarget(chatId, item?.payload || {}, intervalSeconds, { persist: false });
      restored += 1;
    } catch (_err) {
      /* ignora jobs invalidos */
    }
  }
  if (restored > 0) {
    console.log(`[auto] ${restored} envio(s) automatico(s) restaurado(s) do banco.`);
  }
}

app.post('/api/messages/auto/start', async (req, res) => {
  try {
    const { intervalSeconds = 60 } = req.body;
    const targetId = await resolveTargetChatId(req.body);
    await startAutoJobForTarget(targetId, req.body || {}, intervalSeconds);
    res.json({ ok: true, message: 'Envio automatico iniciado.', chatId: targetId });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/api/messages/auto/start-batch', async (req, res) => {
  try {
    const { intervalSeconds = 60, chatIds = [] } = req.body || {};
    const normalizedIds = normalizeChatIdList(chatIds);
    if (normalizedIds.length === 0) {
      throw new Error('Informe ao menos um chatId para iniciar o automatico.');
    }
    const started = [];
    const errors = [];
    for (const chatId of normalizedIds) {
      try {
        await startAutoJobForTarget(chatId, req.body || {}, intervalSeconds, { persist: false });
        started.push(chatId);
      } catch (err) {
        errors.push({ chatId, error: err.message });
      }
    }
    if (started.length > 0) {
      await persistAutoJobs();
    }
    res.json({
      ok: started.length > 0,
      started,
      errors,
      message:
        errors.length === 0
          ? `Envio automatico iniciado em ${started.length} chat(s).`
          : `Iniciado em ${started.length} chat(s), com ${errors.length} erro(s).`
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.post('/api/messages/auto/stop', async (req, res) => {
  try {
    const targetId = normalizeChatId(req.body.chatId);
    const job = autoJobs.get(targetId);
    if (!job) {
      return res.status(404).json({ ok: false, error: 'Nenhum envio automatico ativo para este chat.' });
    }

    clearInterval(job.timerId);
    autoJobs.delete(targetId);
    await persistAutoJobs();
    res.json({ ok: true, message: 'Envio automatico parado.', chatId: targetId });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

app.get('/api/messages/auto/list', (_req, res) => {
  const jobs = Array.from(autoJobs.entries()).map(([chatId, job]) => ({
    chatId,
    intervalSeconds: job.intervalSeconds,
    type: job.payload.type
  }));

  res.json({ ok: true, jobs });
});

app.post('/api/session/logout', async (_req, res) => {
  try {
    await stopAllAutoJobs({ persist: true });
    await clearPersistedAutoJobs();

    if (client) {
      await client.logout();
      client = null;
    }

    if (fs.existsSync(tokensDir)) {
      fs.rmSync(tokensDir, { recursive: true, force: true });
    }

    isConnected = false;
    currentQr = null;
    currentStatus = 'DISCONNECTED';
    hostProfileCache = null;
    hostProfilePicCdnUrl = null;
    res.json({ ok: true, message: 'Sessao encerrada.' });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.use((req, res) => {
  res.status(404).json({
    ok: false,
    error: 'Endpoint nao encontrado.',
    method: req.method,
    path: req.originalUrl
  });
});

async function bootstrap() {
  await initPersistence();
  await restorePersistedAutoJobs();
  app.listen(PORT, () => {
    console.log(`Backend rodando em http://localhost:${PORT}`);
    console.log('[ai] Configure as secret keys pela tela de configuracao da IA.');
  });
}

bootstrap().catch((err) => {
  console.error('[bootstrap]', err.message);
  process.exit(1);
});
