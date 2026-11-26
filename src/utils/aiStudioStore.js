import { STANDARD_POINT_VALUES } from '../config.js';
import { generateUUID, parseQuestionRows } from './helpers.js';

const AI_STUDIO_STORAGE_KEY = 'tnt-trivia-ai-studio-v1';
const AI_STUDIO_DB_NAME = 'tnt-trivia-ai-studio-db';
const AI_STUDIO_DB_VERSION = 1;
const STUDIO_STORE = 'studio';
const HANDLES_STORE = 'handles';
const STUDIO_RECORD_KEY = 'main';
const FOLDER_HANDLE_KEY = 'triviaFolder';

export function createDefaultAiStudioData() {
  return {
    styleProfile: '',
    customInstructions: '',
    archive: [],
    linkedFolderMeta: null,
  };
}

function normalizeStudioData(parsed) {
  return {
    styleProfile: typeof parsed?.styleProfile === 'string' ? parsed.styleProfile : '',
    customInstructions: typeof parsed?.customInstructions === 'string' ? parsed.customInstructions : '',
    archive: Array.isArray(parsed?.archive) ? parsed.archive : [],
    linkedFolderMeta: parsed?.linkedFolderMeta && typeof parsed.linkedFolderMeta === 'object'
      ? parsed.linkedFolderMeta
      : null,
  };
}

function openAiStudioDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const request = indexedDB.open(AI_STUDIO_DB_NAME, AI_STUDIO_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STUDIO_STORE)) {
        db.createObjectStore(STUDIO_STORE);
      }
      if (!db.objectStoreNames.contains(HANDLES_STORE)) {
        db.createObjectStore(HANDLES_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet(storeName, key) {
  const db = await openAiStudioDb();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(storeName, key, value) {
  const db = await openAiStudioDb();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve(true);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function idbDelete(storeName, key) {
  const db = await openAiStudioDb();
  if (!db) return false;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve(true);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

function writeLocalStorageMirror(data) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(AI_STUDIO_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Archive exceeded localStorage ~5MB quota; store lightweight cache (IndexedDB holds full archive)
    try {
      const compact = {
        styleProfile: data.styleProfile || '',
        customInstructions: data.customInstructions || '',
        linkedFolderMeta: data.linkedFolderMeta || null,
        archive: (data.archive || []).slice(0, 20),
      };
      window.localStorage.setItem(AI_STUDIO_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore if localStorage is completely unavailable
    }
  }
}

export function loadAiStudioData() {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultAiStudioData();
  }
  try {
    const raw = window.localStorage.getItem(AI_STUDIO_STORAGE_KEY);
    if (!raw) return createDefaultAiStudioData();
    return normalizeStudioData(JSON.parse(raw));
  } catch (err) {
    console.error('Could not load AI Studio data', err);
    return createDefaultAiStudioData();
  }
}

export async function loadAiStudioDataAsync() {
  try {
    const fromIdb = await idbGet(STUDIO_STORE, STUDIO_RECORD_KEY);
    if (fromIdb) {
      return normalizeStudioData(fromIdb);
    }
  } catch (err) {
    console.error('Could not read AI Studio IndexedDB, falling back to localStorage', err);
  }

  const fromLocal = loadAiStudioData();
  // Auto-migrate existing localStorage data into IndexedDB
  if (fromLocal.archive.length > 0 || fromLocal.styleProfile || fromLocal.customInstructions) {
    idbSet(STUDIO_STORE, STUDIO_RECORD_KEY, fromLocal).catch(() => {});
  }
  return fromLocal;
}

export function saveAiStudioData(data) {
  const normalized = normalizeStudioData(data);
  writeLocalStorageMirror(normalized);
  idbSet(STUDIO_STORE, STUDIO_RECORD_KEY, normalized).catch((err) => {
    console.error('Could not save AI Studio data to IndexedDB', err);
  });
}

export async function saveAiStudioDataAsync(data) {
  const normalized = normalizeStudioData(data);
  writeLocalStorageMirror(normalized);
  try {
    await idbSet(STUDIO_STORE, STUDIO_RECORD_KEY, normalized);
  } catch (err) {
    console.error('Could not save AI Studio data to IndexedDB', err);
  }
  return normalized;
}

export function supportsDirectoryPicker() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export async function saveLinkedFolderHandle(dirHandle) {
  if (!dirHandle) return false;
  try {
    return await idbSet(HANDLES_STORE, FOLDER_HANDLE_KEY, dirHandle);
  } catch (err) {
    console.error('Could not persist linked folder handle', err);
    return false;
  }
}

export async function loadLinkedFolderHandle() {
  try {
    return await idbGet(HANDLES_STORE, FOLDER_HANDLE_KEY);
  } catch (err) {
    console.error('Could not read linked folder handle', err);
    return null;
  }
}

export async function clearLinkedFolderHandle() {
  try {
    return await idbDelete(HANDLES_STORE, FOLDER_HANDLE_KEY);
  } catch (err) {
    console.error('Could not clear linked folder handle', err);
    return false;
  }
}

export async function ensureDirectoryReadPermission(dirHandle) {
  if (!dirHandle) return false;
  if (typeof dirHandle.queryPermission === 'function') {
    const current = await dirHandle.queryPermission({ mode: 'read' });
    if (current === 'granted') return true;
  }
  if (typeof dirHandle.requestPermission === 'function') {
    const requested = await dirHandle.requestPermission({ mode: 'read' });
    return requested === 'granted';
  }
  return true;
}

export function isSpreadsheetFileName(fileName = '') {
  const base = String(fileName || '').split(/[\\/]/).pop() || '';
  if (!base || base.startsWith('~$') || base.startsWith('.')) return false;
  return /\.(xlsx|xls|csv)$/i.test(base);
}

export function normalizeSourceKey(pathOrName = '') {
  return String(pathOrName || '').replace(/\\/g, '/').trim().toLowerCase();
}

export async function collectSpreadsheetsFromDirectoryHandle(dirHandle, prefix = '') {
  const found = [];
  if (!dirHandle || typeof dirHandle.values !== 'function') return found;

  for await (const entry of dirHandle.values()) {
    if (!entry?.name || entry.name.startsWith('.')) continue;
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      const nested = await collectSpreadsheetsFromDirectoryHandle(entry, relPath);
      found.push(...nested);
    } else if (entry.kind === 'file' && isSpreadsheetFileName(entry.name)) {
      try {
        const file = await entry.getFile();
        found.push({
          file,
          name: entry.name,
          relativePath: relPath,
          lastModified: file.lastModified || 0,
        });
      } catch (err) {
        console.warn(`Skipping unreadable file ${relPath}:`, err);
      }
    }
  }

  found.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return found;
}

export function shouldSkipUnchangedFile(existingArchive = [], sourcePath = '', lastModified = 0) {
  const key = normalizeSourceKey(sourcePath);
  if (!key || !lastModified) return false;
  return existingArchive.some(
    (game) =>
      normalizeSourceKey(game?.sourceKey || game?.sourcePath || game?.name) === key &&
      Number(game?.sourceModifiedAt || 0) === Number(lastModified),
  );
}

export function mergeSyncedArchiveGames(existingArchive = [], incomingGames = []) {
  const next = [...(existingArchive || [])];
  const indexByKey = new Map();
  next.forEach((game, idx) => {
    const key = normalizeSourceKey(game?.sourceKey || game?.sourcePath || game?.name);
    if (key && !indexByKey.has(key)) {
      indexByKey.set(key, idx);
    }
  });

  let added = 0;
  let updated = 0;
  const toPrepend = [];

  for (const game of incomingGames || []) {
    if (!game) continue;
    const key = normalizeSourceKey(game.sourceKey || game.sourcePath || game.name);
    if (key && indexByKey.has(key)) {
      const idx = indexByKey.get(key);
      next[idx] = { ...game, id: next[idx].id };
      updated += 1;
    } else {
      toPrepend.push(game);
      if (key) indexByKey.set(key, -1);
      added += 1;
    }
  }

  return {
    archive: [...toPrepend, ...next],
    added,
    updated,
  };
}

export function extractArchiveGameFromBoardState(gameState, name) {
  const categories = (gameState?.categories || [])
    .map((cat) => {
      const questions = (cat?.questions || [])
        .filter((q) => q?.text?.trim() && q?.answer?.trim())
        .map((q) => ({
          value: q.kind === 'booster' ? 'BOOST' : String(q.points),
          prompt: q.text.trim(),
          answer: q.answer.trim(),
          notes: (q.notes || '').trim(),
        }));
      return {
        title: (cat?.title || '').trim() || 'Untitled Category',
        questions,
      };
    })
    .filter((cat) => cat.questions.length > 0);

  const finalQuestions = (gameState?.finalRound?.questions || [])
    .filter((q) => q?.text?.trim() && q?.answer?.trim())
    .map((q) => ({
      title: (q.title || '').trim() || 'Final Question',
      prompt: q.text.trim(),
      answer: q.answer.trim(),
      notes: (q.notes || '').trim(),
    }));

  const totalCount =
    categories.reduce((sum, c) => sum + c.questions.length, 0) + finalQuestions.length;

  if (totalCount === 0) {
    return null;
  }

  return {
    id: generateUUID(),
    name: name || `Board Snapshot (${new Date().toLocaleDateString()})`,
    importedAt: Date.now(),
    categories,
    finalQuestions,
  };
}

export function extractArchiveGameFromSpreadsheetRows(rows, fileName, meta = {}) {
  const entries = parseQuestionRows(rows || []);
  const catMap = Array.from({ length: 6 }, (_, i) => ({
    title: `Category ${i + 1}`,
    questions: [],
  }));
  const finalQuestions = [];

  entries.forEach((entry) => {
    if (entry.kind === 'category') {
      if (entry.title && catMap[entry.categoryIndex]) {
        catMap[entry.categoryIndex].title = entry.title;
      }
      return;
    }
    if (entry.kind === 'final') {
      if (entry.prompt && entry.answer) {
        finalQuestions.push({
          title: entry.title || `Final Question ${entry.questionIndex + 1}`,
          prompt: entry.prompt,
          answer: entry.answer,
          notes: entry.notes || '',
        });
      }
      return;
    }
    if (entry.kind === 'board') {
      const cat = catMap[entry.categoryIndex];
      if (!cat) return;
      if (entry.categoryTitle) {
        cat.title = entry.categoryTitle;
      }
      if (entry.prompt && entry.answer) {
        const value =
          entry.questionIndex === 6
            ? 'BOOST'
            : String(STANDARD_POINT_VALUES[entry.questionIndex] || 10);
        cat.questions.push({
          value,
          prompt: entry.prompt,
          answer: entry.answer,
          notes: entry.notes || '',
        });
      }
    }
  });

  const categories = catMap.filter((c) => c.questions.length > 0);
  const totalCount =
    categories.reduce((sum, c) => sum + c.questions.length, 0) + finalQuestions.length;

  if (totalCount === 0) {
    return null;
  }

  const displayName = (meta.sourcePath || fileName || 'Imported Spreadsheet').replace(/\\/g, '/');
  return {
    id: generateUUID(),
    name: displayName,
    sourceKey: normalizeSourceKey(meta.sourcePath || fileName || displayName),
    sourcePath: meta.sourcePath ? String(meta.sourcePath).replace(/\\/g, '/') : '',
    sourceModifiedAt: Number(meta.sourceModifiedAt || 0),
    importedAt: Date.now(),
    categories,
    finalQuestions,
  };
}

export function getArchiveStats(archive = []) {
  let totalCategories = 0;
  let totalQuestions = 0;
  (archive || []).forEach((game) => {
    totalCategories += (game.categories || []).length;
    (game.categories || []).forEach((cat) => {
      totalQuestions += (cat.questions || []).length;
    });
    totalQuestions += (game.finalQuestions || []).length;
  });
  return {
    totalGames: (archive || []).length,
    totalCategories,
    totalQuestions,
  };
}

export function sampleStyleExamples(archive = [], maxExamples = 24) {
  const buckets = {
    '10': [],
    '20': [],
    '30': [],
    '40': [],
    '50': [],
    '60': [],
    BOOST: [],
    FINAL: [],
  };

  (archive || []).forEach((game) => {
    (game.categories || []).forEach((cat) => {
      (cat.questions || []).forEach((q) => {
        const key = String(q.value || '').toUpperCase() === 'BOOST' ? 'BOOST' : String(q.value);
        if (buckets[key]) {
          buckets[key].push({
            category: cat.title,
            value: key,
            prompt: q.prompt,
            answer: q.answer,
            notes: q.notes || '',
          });
        }
      });
    });
    (game.finalQuestions || []).forEach((fq) => {
      buckets.FINAL.push({
        category: fq.title,
        value: 'FINAL',
        prompt: fq.prompt,
        answer: fq.answer,
        notes: fq.notes || '',
      });
    });
  });

  const keys = Object.keys(buckets);
  const perBucket = Math.max(1, Math.floor(maxExamples / keys.length));
  const picked = [];

  keys.forEach((key) => {
    const list = buckets[key];
    if (!list.length) return;
    const step = Math.max(1, Math.floor(list.length / perBucket));
    let addedForKey = 0;
    for (let i = 0; i < list.length && picked.length < maxExamples && addedForKey < perBucket; i += step) {
      picked.push(list[i]);
      addedForKey += 1;
    }
  });

  return picked.slice(0, maxExamples);
}

export function getAvoidAnswersList(archive = [], currentBoardState = null, limit = 180) {
  const seen = new Set();
  const ordered = [];

  const pushAnswer = (ans) => {
    const clean = String(ans || '').trim();
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (seen.has(norm)) return;
    seen.add(norm);
    ordered.push(clean);
  };

  if (currentBoardState) {
    (currentBoardState.categories || []).forEach((cat) => {
      (cat.questions || []).forEach((q) => pushAnswer(q.answer));
    });
    (currentBoardState.finalRound?.questions || []).forEach((fq) => pushAnswer(fq.answer));
  }

  const sortedGames = [...(archive || [])].sort((a, b) => (b.importedAt || 0) - (a.importedAt || 0));
  for (const game of sortedGames) {
    for (const cat of game.categories || []) {
      for (const q of cat.questions || []) {
        pushAnswer(q.answer);
        if (ordered.length >= limit) return ordered;
      }
    }
    for (const fq of game.finalQuestions || []) {
      pushAnswer(fq.answer);
      if (ordered.length >= limit) return ordered;
    }
  }

  return ordered;
}
