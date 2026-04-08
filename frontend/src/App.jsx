import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';

function ProfileAvatar({ photoUrl, name, className = '', priority = false }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);
  const initials = useMemo(() => {
    const w = String(name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (w.length >= 2) return (w[0][0] + w[1][0]).toUpperCase();
    if (w.length === 1 && w[0].length >= 2) return w[0].slice(0, 2).toUpperCase();
    if (w.length === 1) return w[0][0].toUpperCase();
    return '?';
  }, [name]);

  const wrap = ['participant-item__avatar', className].filter(Boolean).join(' ');

  if (photoUrl && !failed) {
    return (
      <span className={wrap}>
        <img
          src={photoUrl}
          alt=""
          className="participant-item__img"
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }
  return (
    <span className={`${wrap} participant-item__avatar--placeholder`.trim()} aria-hidden="true">
      {initials}
    </span>
  );
}

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

function apiUrl(path) {
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${p}`;
}

const DEFAULT_FORM = {
  chatId: '',
  groupName: '',
  type: 'text',
  text: '',
  mediaUrl: '',
  fileName: '',
  caption: '',
  intervalSeconds: 60
};

const DEFAULT_AI_FORM = {
  enabled: false,
  provider: 'openai',
  respondInGroups: false,
  onlyListedChats: false,
  allowedChatIds: [],
  ignoredGroupSenderIds: [],
  systemPrompt: 'Voce e um assistente para WhatsApp. Responda curto e educado em portugues brasileiro.',
  modelByProvider: {
    openai: 'gpt-4o-mini',
    claude: 'claude-3-5-haiku-latest',
    gemini: 'gemini-1.5-flash',
    grok: 'grok-2-latest',
    deepseek: 'deepseek-chat'
  },
  apiKeys: {
    openai: '',
    claude: '',
    gemini: '',
    grok: '',
    deepseek: ''
  },
  hasApiKeyByProvider: {
    openai: false,
    claude: false,
    gemini: false,
    grok: false,
    deepseek: false
  }
};

const AI_PROVIDERS = ['openai', 'claude', 'gemini', 'grok', 'deepseek'];

const AI_PROVIDER_META = {
  openai: { label: 'OpenAI', icon: '◎' },
  claude: { label: 'Claude', icon: '✶' },
  gemini: { label: 'Gemini', icon: '✦' },
  grok: { label: 'Grok', icon: '✧' },
  deepseek: { label: 'DeepSeek', icon: '◉' }
};

const AI_KEY_PLACEHOLDERS = {
  openai: 'sk-...',
  claude: 'sk-ant-...',
  gemini: 'AIza...',
  grok: 'xai-...',
  deepseek: 'sk-...'
};

function trimParticipantName(name) {
  return String(name || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function participantDisplayName(participant, waId) {
  const name = trimParticipantName(participant?.name);
  if (name) return name;
  const user = String(waId || '').split('@')[0];
  return user || String(waId || '').trim() || 'Sem nome';
}

/** Segunda linha: numero legivel em @c.us; caso contrario o JID completo */
function formatParticipantIdLine(waId) {
  const id = String(waId || '').trim();
  if (!id) return '';
  const at = id.indexOf('@');
  if (at === -1) return id;
  const user = id.slice(0, at);
  const server = id.slice(at + 1);
  if (server === 'c.us' && /^\d+$/.test(user)) {
    if (user.length === 13 && user.startsWith('55')) {
      const ddd = user.slice(2, 4);
      const rest = user.slice(4);
      if (rest.length === 9) return `+55 (${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`;
      if (rest.length === 8) return `+55 (${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
    }
    return `+${user}`;
  }
  return id;
}

export default function App() {
  const [session, setSession] = useState({
    connected: false,
    status: 'DISCONNECTED',
    qrCode: null,
    me: null
  });
  const [chats, setChats] = useState([]);
  const [search, setSearch] = useState('');
  const [chatListFilter, setChatListFilter] = useState('groups');
  /** IDs marcados para receber o mesmo envio automatico (mensagem + intervalo abaixo). */
  const [autoTargetChatIds, setAutoTargetChatIds] = useState([]);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [autoJobs, setAutoJobs] = useState([]);
  const [aiForm, setAiForm] = useState(DEFAULT_AI_FORM);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [loadingChats, setLoadingChats] = useState(false);
  const [loadingAutoJobs, setLoadingAutoJobs] = useState(false);
  const [loadingStage, setLoadingStage] = useState('Carregando...');
  const [aiManualChatId, setAiManualChatId] = useState('');
  const [aiIgnoredGroupSenderInput, setAiIgnoredGroupSenderInput] = useState('');
  const [iaPickerSearch, setIaPickerSearch] = useState('');
  const [iaPickerFilter, setIaPickerFilter] = useState('all');
  const [iaParticipantsGroupId, setIaParticipantsGroupId] = useState('');
  const [groupParticipants, setGroupParticipants] = useState([]);
  const [loadingGroupParticipants, setLoadingGroupParticipants] = useState(false);
  const [groupParticipantsError, setGroupParticipantsError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [feedbackTone, setFeedbackTone] = useState('neutral');
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);

  const filteredChats = useMemo(() => {
    let list = chats;
    if (chatListFilter === 'groups') list = list.filter((c) => c.isGroup);
    else if (chatListFilter === 'contacts') list = list.filter((c) => !c.isGroup);
    const term = search.toLowerCase();
    if (!term) return list;
    return list.filter((c) => c.name.toLowerCase().includes(term) || c.id.toLowerCase().includes(term));
  }, [chats, search, chatListFilter]);

  const selectedChatMeta = useMemo(() => {
    if (!form.chatId) return null;
    return chats.find((c) => c.id === form.chatId) || null;
  }, [chats, form.chatId]);

  const sessionMePhotoSrc = useMemo(() => {
    const me = session.me;
    if (!me) return '';
    if (me.photoNeedsProxy && !me.photoUrl) {
      return apiUrl('/session/me/wa-profile-pic');
    }
    return me.photoUrl || '';
  }, [session.me]);

  const activeAiMeta = AI_PROVIDER_META[aiForm.provider] || { label: aiForm.provider, icon: '●' };

  const chatNameById = useMemo(() => {
    const m = new Map();
    chats.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [chats]);

  const effectiveAutoTargetIds = useMemo(() => {
    const marked = [...new Set(autoTargetChatIds)].filter(Boolean);
    if (marked.length > 0) return marked;
    const one = String(form.chatId || '').trim();
    return one ? [one] : [];
  }, [autoTargetChatIds, form.chatId]);

  const iaPickerFilteredChats = useMemo(() => {
    let list = chats;
    if (iaPickerFilter === 'groups') list = list.filter((c) => c.isGroup);
    else if (iaPickerFilter === 'contacts') list = list.filter((c) => !c.isGroup);
    const term = iaPickerSearch.toLowerCase().trim();
    if (!term) return list;
    return list.filter((c) => c.name.toLowerCase().includes(term) || c.id.toLowerCase().includes(term));
  }, [chats, iaPickerSearch, iaPickerFilter]);

  const iaAllowedGroupIds = useMemo(() => {
    const ids = aiForm.allowedChatIds || [];
    return ids.filter((id) => String(id).trim().endsWith('@g.us'));
  }, [aiForm.allowedChatIds]);

  const mediaRequired = form.type !== 'text';
  const hasMediaUrl = Boolean(String(form.mediaUrl || '').trim());
  const canSendMedia = !mediaRequired || hasMediaUrl;

  const fileAccept =
    form.type === 'image' || form.type === 'sticker'
      ? 'image/*'
      : form.type === 'video'
        ? 'video/*'
        : form.type === 'audio'
          ? 'audio/*'
          : '*/*';

  async function request(path, method = 'get', data = undefined) {
    const response = await axios({ url: apiUrl(path), method, data });
    return response.data;
  }

  function normalizeProviderMap(source, fallback) {
    const out = { ...fallback };
    AI_PROVIDERS.forEach((provider) => {
      const value = source?.[provider];
      if (typeof value === 'string') out[provider] = value;
      else if (typeof value === 'boolean') out[provider] = value;
    });
    return out;
  }

  function buildAiConfigPayload(form) {
    return {
      enabled: form.enabled,
      provider: form.provider,
      respondInGroups: form.respondInGroups,
      onlyListedChats: form.onlyListedChats,
      allowedChatIds: form.allowedChatIds || [],
      ignoredGroupSenderIds: form.ignoredGroupSenderIds || [],
      systemPrompt: form.systemPrompt,
      modelByProvider: form.modelByProvider,
      apiKeys: form.apiKeys
    };
  }

  function mergeAiConfigInto(prev, cfg) {
    if (!cfg || typeof cfg !== 'object') return prev;
    return {
      ...prev,
      ...cfg,
      modelByProvider: normalizeProviderMap(cfg.modelByProvider, prev.modelByProvider),
      hasApiKeyByProvider: normalizeProviderMap(cfg.hasApiKeyByProvider, prev.hasApiKeyByProvider),
      allowedChatIds: Array.isArray(cfg.allowedChatIds) ? cfg.allowedChatIds : prev.allowedChatIds || [],
      ignoredGroupSenderIds: Array.isArray(cfg.ignoredGroupSenderIds)
        ? cfg.ignoredGroupSenderIds
        : prev.ignoredGroupSenderIds || [],
      onlyListedChats: typeof cfg.onlyListedChats === 'boolean' ? cfg.onlyListedChats : prev.onlyListedChats,
      apiKeys: normalizeProviderMap(cfg.apiKeys, prev.apiKeys)
    };
  }

  function normalizeChatIdList(ids) {
    if (!Array.isArray(ids)) return [];
    return [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))];
  }

  function applySessionPayload(data) {
    setSession((prev) => {
      const connected = Boolean(data?.connected);
      return {
        connected,
        status: data?.status || 'DISCONNECTED',
        qrCode: data?.qrCode ?? null,
        me: connected ? (data?.me !== undefined ? data.me : prev.me) : null
      };
    });
  }

  async function refreshSession() {
    const data = await request('/session/status');
    applySessionPayload(data);
  }

  async function refreshChats(options = {}) {
    const { showLoading = false } = options;
    if (showLoading) {
      setLoadingStage('Atualizando chats...');
      setLoading(true);
    }
    setLoadingChats(true);
    try {
      const data = await request('/chats');
      setChats(data.chats || []);
    } finally {
      setLoadingChats(false);
      if (showLoading) setLoading(false);
    }
  }

  async function refreshAutoJobs() {
    setLoadingAutoJobs(true);
    try {
      const data = await request('/messages/auto/list');
      setAutoJobs(data.jobs || []);
    } finally {
      setLoadingAutoJobs(false);
    }
  }

  async function refreshAiConfig() {
    const data = await request('/ai/config');
    const cfg = data.config || {};
    setAiForm((prev) => ({
      ...prev,
      ...cfg,
      modelByProvider: normalizeProviderMap(cfg.modelByProvider, prev.modelByProvider),
      hasApiKeyByProvider: normalizeProviderMap(cfg.hasApiKeyByProvider, prev.hasApiKeyByProvider),
      apiKeys: normalizeProviderMap(cfg.apiKeys, prev.apiKeys),
      allowedChatIds: Array.isArray(cfg.allowedChatIds) ? cfg.allowedChatIds : prev.allowedChatIds || [],
      ignoredGroupSenderIds: Array.isArray(cfg.ignoredGroupSenderIds)
        ? cfg.ignoredGroupSenderIds
        : prev.ignoredGroupSenderIds || [],
      onlyListedChats: typeof cfg.onlyListedChats === 'boolean' ? cfg.onlyListedChats : prev.onlyListedChats
    }));
  }

  async function refreshPreferences() {
    const data = await request('/preferences');
    const prefs = data.preferences || {};
    setAutoTargetChatIds(normalizeChatIdList(prefs.autoTargetChatIds));
    setPreferencesLoaded(true);
  }

  async function startSession() {
    setLoadingStage('Iniciando sessao...');
    setLoading(true);
    setFeedback('');
    setFeedbackTone('neutral');
    refreshSession().catch(() => null);
    const statusPollId = setInterval(() => {
      refreshSession().catch(() => null);
    }, 1200);
    try {
      const data = await request('/session/start', 'post');
      applySessionPayload(data);
      setFeedback('Sessao iniciada. Leia o QR, se aparecer.');
      setFeedbackTone('success');
      if (data.connected) {
        await refreshChats();
      }
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
    } finally {
      clearInterval(statusPollId);
      setLoading(false);
    }
  }

  async function sendMessage() {
    if (!canSendMedia) {
      setFeedback(
        'Para este tipo de mensagem, escolha um arquivo no PC (upload) ou preencha URL/caminho no campo de midia.'
      );
      setFeedbackTone('error');
      return;
    }
    setLoadingStage('Enviando mensagem...');
    setLoading(true);
    setFeedback('');
    setFeedbackTone('neutral');
    try {
      await request('/messages/send', 'post', form);
      setFeedback('Mensagem enviada com sucesso.');
      setFeedbackTone('success');
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
    } finally {
      setLoading(false);
    }
  }

  async function uploadLocalFile(file) {
    if (!file) return;
    setUploading(true);
    setFeedback('');
    setFeedbackTone('neutral');
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await axios.post(apiUrl('/files/upload'), formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const data = response.data;
      if (!data.ok) {
        throw new Error(data.error || 'Upload falhou.');
      }
      setForm((prev) => ({
        ...prev,
        mediaUrl: data.mediaUrl != null ? String(data.mediaUrl).trim() : '',
        fileName: data.fileName || file.name
      }));
      setFeedback('Arquivo enviado do computador com sucesso.');
      setFeedbackTone('success');
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
    } finally {
      setUploading(false);
    }
  }

  function toggleAutoTargetChatId(chatId) {
    const id = String(chatId || '').trim();
    if (!id) return;
    setAutoTargetChatIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function clearAllAutoTargets() {
    setAutoTargetChatIds([]);
    try {
      await request('/preferences', 'post', { autoTargetChatIds: [] });
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
      await refreshPreferences().catch(() => null);
    }
  }

  async function startAutoSend() {
    if (!canSendMedia) {
      setFeedback(
        'Envio automatico com midia exige arquivo enviado ou URL/caminho no campo de midia.'
      );
      setFeedbackTone('error');
      return;
    }
    if (effectiveAutoTargetIds.length === 0) {
      setFeedback('Marque um ou mais chats na lista (caixas) ou clique num destino para usar so ele no automatico.');
      setFeedbackTone('error');
      return;
    }
    setLoadingStage('Iniciando envio automatico...');
    setLoading(true);
    setFeedback('');
    setFeedbackTone('neutral');
    try {
      const chatIds = normalizeChatIdList(effectiveAutoTargetIds);
      const data = await request('/messages/auto/start-batch', 'post', {
        ...form,
        groupName: '',
        chatIds
      });
      const started = Array.isArray(data.started) ? data.started : [];
      const errors = Array.isArray(data.errors) ? data.errors : [];
      const ok = started.length;
      const prettyErrors = errors.map((item) => {
        const id = item?.chatId || '';
        const label = chatNameById.get(id) || id || 'chat';
        return `${label}: ${item?.error || 'falha desconhecida'}`;
      });
      if (errors.length === 0) {
        setFeedback(`Envio automatico iniciado em ${ok} chat(s).`);
        setFeedbackTone('success');
      } else if (ok > 0) {
        setFeedback(`Iniciado em ${ok} chat(s). Falhas: ${prettyErrors.join(' | ')}`);
        setFeedbackTone('error');
      } else {
        setFeedback(prettyErrors.join(' | '));
        setFeedbackTone('error');
      }
      await refreshAutoJobs();
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
    } finally {
      setLoading(false);
    }
  }

  async function stopAutoSend(chatId) {
    setLoadingStage('Parando envio automatico...');
    setLoading(true);
    setFeedback('');
    setFeedbackTone('neutral');
    try {
      await request('/messages/auto/stop', 'post', { chatId });
      setFeedback('Envio automatico interrompido.');
      setFeedbackTone('success');
      await refreshAutoJobs();
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
    } finally {
      setLoading(false);
    }
  }

  async function stopAutoForSelectedTargets() {
    if (effectiveAutoTargetIds.length === 0) {
      setFeedback('Nenhum chat selecionado para parar.');
      setFeedbackTone('error');
      return;
    }
    setLoadingStage('Parando envios selecionados...');
    setLoading(true);
    setFeedback('');
    setFeedbackTone('neutral');
    try {
      let stopped = 0;
      for (const chatId of effectiveAutoTargetIds) {
        try {
          await request('/messages/auto/stop', 'post', { chatId });
          stopped += 1;
        } catch (_e) {
          /* job pode nao existir */
        }
      }
      setFeedback(`Solicitado parar automatico em ${effectiveAutoTargetIds.length} chat(s) (${stopped} com job ativo).`);
      setFeedbackTone('success');
      await refreshAutoJobs();
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    setLoadingStage('Encerrando sessao...');
    setLoading(true);
    setFeedback('');
    setFeedbackTone('neutral');
    try {
      await request('/session/logout', 'post');
      setSession({ connected: false, status: 'DISCONNECTED', qrCode: null, me: null });
      setChats([]);
      setAutoJobs([]);
      setForm(DEFAULT_FORM);
      setAiForm(DEFAULT_AI_FORM);
      setIaParticipantsGroupId('');
      setIaPickerSearch('');
      setAiManualChatId('');
      setGroupParticipants([]);
      setFeedback('Sessao encerrada.');
      setFeedbackTone('success');
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
    } finally {
      setLoading(false);
    }
  }

  async function saveAiConfig() {
    setSavingAi(true);
    setFeedback('');
    setFeedbackTone('neutral');
    try {
      const data = await request('/ai/config', 'post', buildAiConfigPayload(aiForm));
      setAiForm((prev) => mergeAiConfigInto(prev, data.config || {}));

      setFeedback('Configuracao de IA salva.');
      setFeedbackTone('success');
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
    } finally {
      setSavingAi(false);
    }
  }

  function addAllowedChatId(rawId) {
    const id = String(rawId || '').trim();
    if (!id) return;
    setAiForm((prev) => {
      if ((prev.allowedChatIds || []).includes(id)) return prev;
      return { ...prev, allowedChatIds: [...(prev.allowedChatIds || []), id] };
    });
  }

  function includeChatInAiList(chat) {
    if (!chat?.id) return;
    const id = String(chat.id).trim();
    if (!id) return;
    addAllowedChatId(id);
    if (chat.isGroup) {
      setIaParticipantsGroupId(id);
    }
  }

  async function removeAllowedChatId(id) {
    const targetId = String(id || '').trim();
    if (!targetId) return;
    setAiForm((prev) => {
      return {
        ...prev,
        allowedChatIds: (prev.allowedChatIds || []).filter((x) => x !== targetId)
      };
    });
    try {
      const data = await request(`/ai/config/allowed-chat/${encodeURIComponent(targetId)}`, 'delete');
      setAiForm((prev) => mergeAiConfigInto(prev, data.config || {}));
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
      await refreshAiConfig().catch(() => null);
    }
  }

  function addIgnoredGroupSender(rawId) {
    const id = String(rawId || '').trim();
    if (!id) return;
    setAiForm((prev) => {
      if ((prev.ignoredGroupSenderIds || []).includes(id)) return prev;
      return { ...prev, ignoredGroupSenderIds: [...(prev.ignoredGroupSenderIds || []), id] };
    });
  }

  async function removeIgnoredGroupSender(id) {
    const targetId = String(id || '').trim();
    if (!targetId) return;
    setAiForm((prev) => {
      return {
        ...prev,
        ignoredGroupSenderIds: (prev.ignoredGroupSenderIds || []).filter((x) => x !== targetId)
      };
    });
    try {
      const data = await request(`/ai/config/ignored-sender/${encodeURIComponent(targetId)}`, 'delete');
      setAiForm((prev) => mergeAiConfigInto(prev, data.config || {}));
    } catch (error) {
      setFeedback(error.response?.data?.error || error.message);
      setFeedbackTone('error');
      await refreshAiConfig().catch(() => null);
    }
  }

  function normalizeParticipantComparable(raw) {
    const value = String(raw || '').trim().toLowerCase();
    if (!value) return '';
    const first = value.split('@')[0];
    const digits = first.replace(/\D/g, '');
    return digits || first;
  }

  function isParticipantIgnored(participantId) {
    const target = normalizeParticipantComparable(participantId);
    if (!target) return false;
    return (aiForm.ignoredGroupSenderIds || []).some((id) => {
      const current = normalizeParticipantComparable(id);
      return current === target;
    });
  }

  function toggleIgnoredParticipant(participantId, checked) {
    const target = normalizeParticipantComparable(participantId);
    if (!target) return;
    setAiForm((prev) => {
      const current = prev.ignoredGroupSenderIds || [];
      if (checked) {
        if (current.some((id) => normalizeParticipantComparable(id) === target)) return prev;
        return { ...prev, ignoredGroupSenderIds: [...current, participantId] };
      }
      return {
        ...prev,
        ignoredGroupSenderIds: current.filter((id) => normalizeParticipantComparable(id) !== target)
      };
    });
  }

  async function refreshGroupParticipants(chatId) {
    if (!chatId) {
      setGroupParticipants([]);
      setGroupParticipantsError('');
      return;
    }
    setLoadingGroupParticipants(true);
    setGroupParticipantsError('');
    try {
      const data = await request(`/groups/${encodeURIComponent(chatId)}/participants`);
      setGroupParticipants(Array.isArray(data.participants) ? data.participants : []);
    } catch (error) {
      setGroupParticipants([]);
      setGroupParticipantsError(error.response?.data?.error || error.message);
    } finally {
      setLoadingGroupParticipants(false);
    }
  }

  useEffect(() => {
    refreshSession().catch(() => null);
    refreshAiConfig().catch(() => null);
    refreshPreferences().catch(() => setPreferencesLoaded(true));
    const interval = setInterval(() => {
      refreshSession().catch(() => null);
      refreshAutoJobs().catch(() => null);
    }, 7000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (session.connected) {
      refreshChats().catch(() => null);
      refreshAutoJobs().catch(() => null);
    }
  }, [session.connected]);

  useEffect(() => {
    if (!session.connected || !iaParticipantsGroupId || !String(iaParticipantsGroupId).endsWith('@g.us')) {
      setGroupParticipants([]);
      setGroupParticipantsError('');
      return;
    }
    refreshGroupParticipants(iaParticipantsGroupId).catch(() => null);
  }, [session.connected, iaParticipantsGroupId]);

  useEffect(() => {
    const allowed = aiForm.allowedChatIds || [];
    if (iaParticipantsGroupId && !allowed.includes(iaParticipantsGroupId)) {
      setIaParticipantsGroupId('');
    }
  }, [aiForm.allowedChatIds, iaParticipantsGroupId]);

  useEffect(() => {
    if (!preferencesLoaded) return undefined;
    const timer = setTimeout(() => {
      request('/preferences', 'post', {
        autoTargetChatIds: normalizeChatIdList(autoTargetChatIds)
      }).catch(() => null);
    }, 200);
    return () => clearTimeout(timer);
  }, [autoTargetChatIds, preferencesLoaded]);

  /** POST /session/start pode demorar; o QR chega antes via GET /session/status — nao manter overlay nesse caso. */
  useEffect(() => {
    if (session.qrCode && !session.connected && loading) {
      setLoading(false);
    }
  }, [session.qrCode, session.connected, loading]);

  const waitingQrScan = Boolean(session.qrCode && !session.connected);
  const isAppBusy = loading && !waitingQrScan;
  const shouldLockBodyScroll = isAppBusy || waitingQrScan;

  useEffect(() => {
    if (!shouldLockBodyScroll) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [shouldLockBodyScroll]);

  return (
    <main className="container" aria-busy={isAppBusy}>
      {isAppBusy && (
        <div className="app-busy-overlay" role="status" aria-live="polite">
          <div className="app-busy-card">
            <div className="app-busy-spinner" aria-hidden />
            <p className="app-busy-text">{loadingStage}</p>
          </div>
        </div>
      )}
      <header className="page-header">
        <div>
          <h1>Gasparzinho</h1>
          <p className="page-header__subtitle">(O agente escravo de isaias)</p>
        </div>
        <div className="status-stack">
          <div className={`status-pill ${session.connected ? 'is-online' : ''}`}>
            {session.connected ? 'Conectado' : 'Desconectado'}
            <code>{session.status}</code>
          </div>
          <div className={`status-pill ai-pill ${aiForm.enabled ? 'is-online' : ''}`}>
            <span className="ai-icon" aria-hidden="true">
              {activeAiMeta.icon}
            </span>
            IA: {activeAiMeta.label} {aiForm.enabled ? 'ativa' : 'desativada'}
          </div>
        </div>
      </header>

      <div className="cards-grid">
      <section className="card">
        <h2>{session.connected ? 'Conectado' : 'Conectar WhatsApp'}</h2>
        {!session.connected && (
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={loading} onClick={startSession}>
              {loading ? 'Iniciando...' : 'Iniciar sessao'}
            </button>
          </div>
        )}
        {session.connected && session.me && (
          <div className="session-me-card">
            <ProfileAvatar
              photoUrl={sessionMePhotoSrc}
              name={session.me.name}
              className="session-me-avatar"
              priority
            />
            <div className="session-me-body">
              <div className="session-me-name">{session.me.name || 'Conta WhatsApp'}</div>
              {session.me.status ? (
                <p className="session-me-status">{session.me.status}</p>
              ) : (
                <p className="session-me-status session-me-status--empty">Sem recado</p>
              )}
            </div>
          </div>
        )}
        <div className="row session-card-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading || !session.connected}
            onClick={() => refreshChats({ showLoading: true })}
          >
            {loadingChats ? 'Atualizando...' : 'Atualizar chats'}
          </button>
          <button type="button" className="btn btn-danger" disabled={loading || !session.connected} onClick={logout}>
            Sair
          </button>
        </div>
        {session.qrCode && (
          <div className="qr-box">
            <img src={session.qrCode} alt="QR Code WhatsApp" />
          </div>
        )}
      </section>

      <section className="card card-wide">
        <h2>Mensagens: envio manual e automatico</h2>
        <p className="hint" style={{ marginTop: '-8px' }}>
          A lista abaixo define o <strong>destino</strong> para enviar agora e para o envio automatico periodico. Isso e
          independente da secao de IA (lista permitida e participantes ignorados ficam la).
        </p>

        <h3>Destino</h3>
        <p className="hint">
          <strong>Clique</strong> na linha do chat para definir o destino do <strong>Enviar agora</strong> (um por vez).
          Marque a <strong>caixa</strong> nos chats que devem receber o <strong>envio automatico</strong> (pode ser
          varios). Se nenhuma caixa estiver marcada, o automatico usa só o destino do clique.
        </p>

        <div className="filter-tabs" role="tablist" aria-label="Filtrar lista de destino">
          <button
            type="button"
            className={`filter-tab ${chatListFilter === 'groups' ? 'active' : ''}`}
            disabled={!session.connected}
            onClick={() => setChatListFilter('groups')}
          >
            Grupos ({chats.filter((c) => c.isGroup).length})
          </button>
          <button
            type="button"
            className={`filter-tab ${chatListFilter === 'contacts' ? 'active' : ''}`}
            disabled={!session.connected}
            onClick={() => setChatListFilter('contacts')}
          >
            Contatos ({chats.filter((c) => !c.isGroup).length})
          </button>
          <button
            type="button"
            className={`filter-tab ${chatListFilter === 'all' ? 'active' : ''}`}
            disabled={!session.connected}
            onClick={() => setChatListFilter('all')}
          >
            Todos ({chats.length})
          </button>
        </div>

        <label>Buscar pelo nome</label>
        <input
          type="search"
          className="input-light"
          placeholder="Digite para filtrar a lista"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          disabled={!session.connected}
          autoComplete="off"
        />

        <div className="chat-list">
          {!session.connected && <p className="hint">Conecte o WhatsApp para carregar a lista.</p>}
          {session.connected && loadingChats && <p className="hint">Carregando chats...</p>}
          {session.connected && filteredChats.length === 0 && (
            <p className="hint">
              {chats.length === 0
                ? 'Nenhum chat carregado. Clique em Atualizar chats.'
                : 'Nenhum resultado neste filtro. Troque o filtro ou a busca.'}
            </p>
          )}
          {filteredChats.map((chat) => (
            <div key={chat.id} className="chat-item-wrap">
              <label className="chat-item-auto-check check-label" title="Incluir no envio automatico">
                <input
                  type="checkbox"
                  checked={autoTargetChatIds.includes(chat.id)}
                  onChange={() => toggleAutoTargetChatId(chat.id)}
                />
              </label>
              <button
                type="button"
                className={`chat-item ${form.chatId === chat.id ? 'selected' : ''}`}
                onClick={() => setForm((prev) => ({ ...prev, chatId: chat.id, groupName: '' }))}
              >
                <ProfileAvatar photoUrl={chat.profilePicUrl} name={chat.name} className="chat-thumb" />
                <span className="chat-item__main">
                  <span className="chat-item__name">{chat.name}</span>
                </span>
                <small>{chat.isGroup ? 'Grupo' : 'Contato'}</small>
              </button>
            </div>
          ))}
        </div>

        {autoTargetChatIds.length > 0 && (
          <div className="row" style={{ marginBottom: 8 }}>
            <button type="button" className="btn btn-outline" onClick={clearAllAutoTargets}>
              Desmarcar todos ({autoTargetChatIds.length} no automatico)
            </button>
          </div>
        )}

        {(selectedChatMeta || form.chatId) && (
          <div className="selection-banner">
            <div className="selection-banner__main">
              <span className="selection-banner__label">Destino para Enviar agora</span>
              <strong>{selectedChatMeta?.name || 'Chat (ID manual ou fora da lista)'}</strong>
              {selectedChatMeta && (
                <span className="selection-banner__type">{selectedChatMeta.isGroup ? 'Grupo' : 'Contato'}</span>
              )}
              {autoTargetChatIds.length > 0 && (
                <span className="selection-banner__type" style={{ marginTop: 6 }}>
                  Automatico: {autoTargetChatIds.length} chat(s) marcado(s)
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setForm((prev) => ({ ...prev, chatId: '', groupName: '' }))}
            >
              Limpar destino manual
            </button>
          </div>
        )}

        <h3>Mensagem e envio</h3>

        <label>Destino (ID preenchido ao clicar na lista)</label>
        <input
          readOnly
          className="input-readonly"
          placeholder="Escolha um grupo ou contato na lista — o ID aparece aqui"
          value={form.chatId}
        />
        <p className="hint" style={{ marginTop: '-6px' }}>
          O campo so preenche quando voce <strong>clica</strong> na lista desta secao. Para colar um ID manualmente, use
          a opcao avancada abaixo.
        </p>

        <details className="advanced-details">
          <summary>Avancado: colar ID manualmente ou enviar só pelo nome do grupo</summary>
          <label>Chat ID (edicao manual)</label>
          <input
            placeholder="Cole o ID se precisar"
            value={form.chatId}
            onChange={(e) => setForm((prev) => ({ ...prev, chatId: e.target.value }))}
          />
          <label>Nome do grupo (só se nao usar ID — o backend resolve o grupo)</label>
          <input
            placeholder="Ex: Equipe Comercial"
            value={form.groupName}
            onChange={(e) => setForm((prev) => ({ ...prev, groupName: e.target.value }))}
          />
        </details>

        <label>Tipo de mensagem</label>
        <select value={form.type} onChange={(e) => setForm((prev) => ({ ...prev, type: e.target.value }))}>
          <option value="text">Texto</option>
          <option value="image">Imagem</option>
          <option value="video">Video</option>
          <option value="audio">Audio (PTT)</option>
          <option value="file">Arquivo/Documento</option>
          <option value="sticker">Sticker</option>
        </select>

        {form.type === 'text' ? (
          <>
            <label>Texto</label>
            <textarea
              rows={4}
              placeholder="Digite a mensagem"
              value={form.text}
              onChange={(e) => setForm((prev) => ({ ...prev, text: e.target.value }))}
            />
          </>
        ) : (
          <>
            <p className="media-hint">
              Obrigatorio: envie um arquivo pelo botao abaixo <strong>ou</strong> preencha URL / caminho completo no
              servidor (ex.: arquivo que o Node consiga ler).
            </p>
            <label>Escolher arquivo do computador</label>
            <input
              type="file"
              accept={fileAccept}
              disabled={uploading || !session.connected}
              onChange={(e) => uploadLocalFile(e.target.files?.[0])}
            />
            {uploading && <p className="hint">Enviando arquivo...</p>}
            <label>URL, data/base64 ou caminho (alternativa ao upload)</label>
            <input
              placeholder="https://... ou data:image/png;base64,... ou caminho absoluto"
              value={form.mediaUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, mediaUrl: e.target.value }))}
            />
            <label>Nome do arquivo (opcional)</label>
            <input
              placeholder="arquivo.ext"
              value={form.fileName}
              onChange={(e) => setForm((prev) => ({ ...prev, fileName: e.target.value }))}
            />
            {(form.type === 'image' || form.type === 'video' || form.type === 'file') && (
              <>
                <label>Legenda (opcional)</label>
                <input
                  placeholder="Legenda"
                  value={form.caption}
                  onChange={(e) => setForm((prev) => ({ ...prev, caption: e.target.value }))}
                />
              </>
            )}
          </>
        )}

        <label>Intervalo para envio automatico (segundos)</label>
        <p className="hint" style={{ marginTop: '-6px' }}>
          O mesmo intervalo e a mesma mensagem valem para todos os chats marcados (ou para o destino do clique se nao
          houver caixa marcada).
        </p>
        <input
          type="number"
          min="1"
          value={form.intervalSeconds}
          onChange={(e) => setForm((prev) => ({ ...prev, intervalSeconds: Number(e.target.value) }))}
        />

        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || uploading || !session.connected || !canSendMedia || !String(form.chatId || '').trim()}
            onClick={sendMessage}
          >
            {loading ? 'Enviando...' : 'Enviar agora'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={
              loading ||
              uploading ||
              !session.connected ||
              !canSendMedia ||
              effectiveAutoTargetIds.length === 0
            }
            onClick={startAutoSend}
          >
            {loading ? 'Iniciando...' : `Iniciar automatico (${effectiveAutoTargetIds.length} chat(s))`}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={loading || uploading || !session.connected || effectiveAutoTargetIds.length === 0}
            onClick={stopAutoForSelectedTargets}
          >
            {loading ? 'Parando...' : 'Parar automatico nesses'}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={loading || uploading || !session.connected || !String(form.chatId || '').trim()}
            onClick={() => stopAutoSend(form.chatId)}
          >
            {loading ? 'Parando...' : 'Parar só no destino do clique'}
          </button>
        </div>

        <div className="auto-jobs">
          <h3>Envios automaticos ativos</h3>
          {loadingAutoJobs && <p className="hint">Atualizando lista de envios...</p>}
          {autoJobs.length === 0 && <p>Nenhum envio ativo.</p>}
          {autoJobs.map((job) => (
            <div key={job.chatId} className="job-item">
              <span>
                <strong>{chatNameById.get(job.chatId) || 'Chat'}</strong>
                <br />
                <small style={{ opacity: 0.85 }}>
                  {job.chatId} | tipo: {job.type} | a cada {job.intervalSeconds}s
                </small>
              </span>
              <button type="button" className="btn btn-ghost" onClick={() => stopAutoSend(job.chatId)}>
                Parar
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="card card-wide">
        <h2>
          Resposta automatica com IA
          <span className={`ai-provider-chip ${aiForm.enabled ? 'is-active' : ''}`}>
            <span className="ai-icon" aria-hidden="true">
              {activeAiMeta.icon}
            </span>
            {activeAiMeta.label}
          </span>
        </h2>

        <div className="row">
          <label>
            <input
              type="checkbox"
              checked={aiForm.enabled}
              onChange={(e) => setAiForm((prev) => ({ ...prev, enabled: e.target.checked }))}
            />{' '}
            Habilitar resposta automatica com IA
          </label>
          <label>
            <input
              type="checkbox"
              checked={aiForm.respondInGroups}
              onChange={(e) => setAiForm((prev) => ({ ...prev, respondInGroups: e.target.checked }))}
              disabled={aiForm.onlyListedChats}
            />{' '}
            Responder tambem em grupos
          </label>
          <label>
            <input
              type="checkbox"
              checked={aiForm.onlyListedChats}
              onChange={(e) => setAiForm((prev) => ({ ...prev, onlyListedChats: e.target.checked }))}
            />{' '}
            Responder apenas nos chats da lista (contatos e grupos escolhidos)
          </label>
        </div>

        <p className="hint">
          Com a lista restrita ligada, so entram chats que voce adicionar. Lista vazia = a IA nao responde ninguem.
          Com ela desligada, vale &quot;todos os contatos&quot; e a opcao de grupos acima.
        </p>

        <h3>Adicionar grupo ou contato à lista da IA</h3>
        <p className="hint">
          Escolha na lista abaixo. Ao incluir um <strong>grupo</strong>, a lista de participantes abre para voce marcar
          quem a IA nao deve responder. Contatos entram só na lista permitida.
        </p>

        <div className="filter-tabs" role="tablist" aria-label="Filtrar lista da IA">
          <button
            type="button"
            className={`filter-tab ${iaPickerFilter === 'groups' ? 'active' : ''}`}
            disabled={!session.connected}
            onClick={() => setIaPickerFilter('groups')}
          >
            Grupos ({chats.filter((c) => c.isGroup).length})
          </button>
          <button
            type="button"
            className={`filter-tab ${iaPickerFilter === 'contacts' ? 'active' : ''}`}
            disabled={!session.connected}
            onClick={() => setIaPickerFilter('contacts')}
          >
            Contatos ({chats.filter((c) => !c.isGroup).length})
          </button>
          <button
            type="button"
            className={`filter-tab ${iaPickerFilter === 'all' ? 'active' : ''}`}
            disabled={!session.connected}
            onClick={() => setIaPickerFilter('all')}
          >
            Todos ({chats.length})
          </button>
        </div>

        <label>Buscar na lista</label>
        <input
          type="search"
          className="input-light"
          placeholder="Nome ou parte do ID"
          value={iaPickerSearch}
          onChange={(e) => setIaPickerSearch(e.target.value)}
          disabled={!session.connected}
          autoComplete="off"
        />

        <div className="ia-picker-list">
          {!session.connected && <p className="hint">Conecte o WhatsApp.</p>}
          {session.connected && iaPickerFilteredChats.length === 0 && (
            <p className="hint">
              {chats.length === 0
                ? 'Nenhum chat. Atualize a lista na secao Conectar.'
                : 'Nenhum resultado. Ajuste o filtro ou a busca.'}
            </p>
          )}
          {session.connected &&
            iaPickerFilteredChats.map((chat) => {
              const inList = (aiForm.allowedChatIds || []).includes(chat.id);
              return (
                <div key={chat.id} className="ia-picker-row">
                  <ProfileAvatar photoUrl={chat.profilePicUrl} name={chat.name} className="chat-thumb" />
                  <div className="ia-picker-row__main">
                    <span className="ia-picker-row__name">{chat.name}</span>
                    <span className="ia-picker-row__id">{chat.id}</span>
                  </div>
                  <span className="ia-picker-row__badge">{chat.isGroup ? 'Grupo' : 'Contato'}</span>
                  <span className="ia-picker-row__actions">
                    {chat.isGroup && inList && (
                      <button
                        type="button"
                        className="btn btn-outline ia-picker-row__btn"
                        onClick={() => setIaParticipantsGroupId(chat.id)}
                      >
                        Participantes
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary ia-picker-row__btn"
                      disabled={inList}
                      onClick={() => includeChatInAiList(chat)}
                    >
                      {inList ? 'Ja na lista' : 'Incluir'}
                    </button>
                  </span>
                </div>
              );
            })}
        </div>

        <details className="advanced-details">
          <summary>Avancado: colar ID do chat manualmente</summary>
          <label>Chat ID</label>
          <div className="row" style={{ alignItems: 'stretch' }}>
            <input
              style={{ flex: 1, minWidth: 0, marginBottom: 0 }}
              className="input-light input-mono"
              placeholder="ex. 5511999999999@c.us ou ...@g.us"
              value={aiManualChatId}
              onChange={(e) => setAiManualChatId(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary"
              style={{ alignSelf: 'center' }}
              onClick={() => {
                addAllowedChatId(aiManualChatId);
                const id = String(aiManualChatId || '').trim();
                if (id.endsWith('@g.us')) setIaParticipantsGroupId(id);
                setAiManualChatId('');
              }}
            >
              Incluir ID
            </button>
          </div>
        </details>

        <h3>Chats permitidos para a IA</h3>
        {(aiForm.allowedChatIds || []).length === 0 ? (
          <p className="hint">Nenhum na lista. Adicione contatos ou grupos acima.</p>
        ) : (
          <div className="ai-allowed-list">
            {(aiForm.allowedChatIds || []).map((id) => (
              <div key={id} className="job-item ai-allowed-row">
                <span>
                  <strong>{chatNameById.get(id) || 'Chat'}</strong>
                  <br />
                  <small style={{ opacity: 0.85 }}>{id}</small>
                </span>
                <span className="ai-allowed-row__actions">
                  {String(id).endsWith('@g.us') && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setIaParticipantsGroupId(id)}
                    >
                      Participantes
                    </button>
                  )}
                  <button type="button" className="btn btn-ghost" onClick={() => removeAllowedChatId(id)}>
                    Remover
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}

        <h3>Participantes do grupo (quem a IA ignora)</h3>
        {iaAllowedGroupIds.length === 0 ? (
          <p className="hint">
            Inclua pelo menos um grupo na lista permitida para configurar participantes ignorados.
          </p>
        ) : (
          <>
            <label>Grupo para editar</label>
            <select
              value={iaParticipantsGroupId}
              onChange={(e) => setIaParticipantsGroupId(e.target.value)}
            >
              <option value="">Selecione um grupo...</option>
              {iaAllowedGroupIds.map((gid) => (
                <option key={gid} value={gid}>
                  {chatNameById.get(gid) || gid}
                </option>
              ))}
            </select>

            {!iaParticipantsGroupId || !String(iaParticipantsGroupId).endsWith('@g.us') ? (
              <p className="hint">
                Escolha um grupo no menu acima, ou use o botao Participantes na lista de chats permitidos, ou inclua um
                grupo pela lista de adicao (abre os participantes automaticamente).
              </p>
            ) : (
              <>
                <p className="hint" style={{ marginTop: 0 }}>
                  Marque quem <strong>nao</strong> deve receber resposta automatica da IA neste grupo (vale para todos os
                  grupos, por pessoa).
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={loadingGroupParticipants}
                    onClick={() => refreshGroupParticipants(iaParticipantsGroupId)}
                  >
                    {loadingGroupParticipants ? 'Carregando participantes...' : 'Atualizar lista de participantes'}
                  </button>
                </div>
                {groupParticipantsError && <p className="hint">{groupParticipantsError}</p>}
                {groupParticipants.length === 0 && !loadingGroupParticipants && !groupParticipantsError ? (
                  <p className="hint">Nenhum participante retornado para este grupo.</p>
                ) : (
                  <div
                    className="participant-list"
                    role="list"
                    aria-label="Participantes do grupo — marque quem a IA ignora"
                  >
                    {groupParticipants.map((participant) => {
                      const pId = String(participant.id || '').trim();
                      if (!pId) return null;
                      const checked = isParticipantIgnored(pId);
                      const displayName = participantDisplayName(participant, pId);
                      const idLine = formatParticipantIdLine(pId);
                      return (
                        <label key={pId} className="participant-item" title={pId} role="listitem">
                          <input
                            type="checkbox"
                            className="participant-item__check"
                            checked={checked}
                            onChange={(e) => toggleIgnoredParticipant(pId, e.target.checked)}
                          />
                          <ProfileAvatar photoUrl={participant.profilePicUrl} name={displayName} />
                          <span className="participant-item__body">
                            <span className="participant-item__name">{displayName}</span>
                            <span className="participant-item__id">{idLine}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}

        <h3>Ignorar pessoas em grupos (manual)</h3>
        <p className="hint">
          Opcional: adicione por ID se precisar. A lista com fotos acima costuma ser mais pratica.
        </p>
        <div className="row" style={{ alignItems: 'stretch' }}>
          <input
            style={{ flex: 1, minWidth: 0, marginBottom: 0 }}
            className="input-light input-mono"
            placeholder="ID do participante (numero ou ...@c.us / ...@lid)"
            value={aiIgnoredGroupSenderInput}
            onChange={(e) => setAiIgnoredGroupSenderInput(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary"
            style={{ alignSelf: 'center' }}
            onClick={() => {
              addIgnoredGroupSender(aiIgnoredGroupSenderInput);
              setAiIgnoredGroupSenderInput('');
            }}
          >
            Adicionar
          </button>
        </div>
        {(aiForm.ignoredGroupSenderIds || []).length === 0 ? (
          <p className="hint">Ninguem ignorado em grupos.</p>
        ) : (
          <div className="ai-allowed-list ai-ignored-ids-list" role="list" aria-label="Pessoas ignoradas em grupos">
            {(aiForm.ignoredGroupSenderIds || []).map((id) => (
              <div key={id} className="job-item" role="listitem">
                <span>
                  <small style={{ opacity: 0.85 }}>{id}</small>
                </span>
                <button type="button" className="btn btn-ghost" onClick={() => removeIgnoredGroupSender(id)}>
                  Remover
                </button>
              </div>
            ))}
          </div>
        )}

        <label>Provedor de IA</label>
        <select value={aiForm.provider} onChange={(e) => setAiForm((prev) => ({ ...prev, provider: e.target.value }))}>
          {AI_PROVIDERS.map((provider) => (
            <option key={provider} value={provider}>
              {AI_PROVIDER_META[provider]?.label || provider}
            </option>
          ))}
        </select>

        <label>Secret key (API)</label>
        <p className="hint" style={{ marginTop: 0 }}>
          Esta chave e usada apenas no provedor selecionado acima. Troque o provedor para editar a chave de outro.
          Campo vazio + Salvar remove a chave desse provedor. Evite compartilhar a tela.
        </p>
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          className="input-light input-mono"
          placeholder={AI_KEY_PLACEHOLDERS[aiForm.provider] || 'Cole a secret key'}
          value={aiForm.apiKeys[aiForm.provider] || ''}
          onChange={(e) =>
            setAiForm((prev) => ({
              ...prev,
              apiKeys: { ...prev.apiKeys, [prev.provider]: e.target.value }
            }))
          }
        />

        <label>Modelo para {AI_PROVIDER_META[aiForm.provider]?.label || aiForm.provider}</label>
        <input
          className="input-light input-mono"
          placeholder="Nome do modelo"
          value={aiForm.modelByProvider[aiForm.provider] || ''}
          onChange={(e) =>
            setAiForm((prev) => ({
              ...prev,
              modelByProvider: { ...prev.modelByProvider, [prev.provider]: e.target.value }
            }))
          }
        />

        <label>Prompt de sistema</label>
        <textarea
          rows={4}
          value={aiForm.systemPrompt}
          onChange={(e) => setAiForm((prev) => ({ ...prev, systemPrompt: e.target.value }))}
        />

        <div className="row">
          <button type="button" className="btn btn-primary" disabled={savingAi} onClick={saveAiConfig}>
            {savingAi ? 'Salvando IA...' : 'Salvar IA'}
          </button>
        </div>
      </section>
      </div>

      {feedback && (
        <div
          className={
            feedbackTone === 'success'
              ? 'feedback feedback--success'
              : feedbackTone === 'error'
                ? 'feedback feedback--error'
                : 'feedback'
          }
          role="status"
        >
          <span className="feedback__text">{feedback}</span>
          <button
            type="button"
            className="feedback__close"
            aria-label="Fechar mensagem"
            onClick={() => {
              setFeedback('');
              setFeedbackTone('neutral');
            }}
          >
            ×
          </button>
        </div>
      )}
    </main>
  );
}
