import { useState, useEffect } from "react";
import { MEDIA_DB_NAME, MEDIA_STORE_NAME, MEDIA_REF_PREFIX, MEDIA_FIELD_NAMES } from '../config.js';

const MAX_MEDIA_CACHE_ENTRIES = 40;
const mediaDataUrlCache = new Map();
let sharedDbPromise = null;

function cacheMediaUrl(id, dataUrl) {
  if (!id || !dataUrl) return;
  if (mediaDataUrlCache.has(id)) {
    mediaDataUrlCache.delete(id);
  } else if (mediaDataUrlCache.size >= MAX_MEDIA_CACHE_ENTRIES) {
    const oldestKey = mediaDataUrlCache.keys().next().value;
    if (oldestKey !== undefined) mediaDataUrlCache.delete(oldestKey);
  }
  mediaDataUrlCache.set(id, dataUrl);
}

function getMediaDb() {
  if (!sharedDbPromise) {
    sharedDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(MEDIA_DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(MEDIA_STORE_NAME)) {
          request.result.createObjectStore(MEDIA_STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onclose = () => { sharedDbPromise = null; };
        db.onversionchange = () => {
          db.close();
          sharedDbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        sharedDbPromise = null;
        reject(request.error);
      };
    });
  }
  return sharedDbPromise;
}

async function putMediaRecord(record) {
  const db = await getMediaDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(MEDIA_STORE_NAME, "readwrite");
    transaction.objectStore(MEDIA_STORE_NAME).put(record);
    transaction.oncomplete = () => {
      if (record?.id && record?.dataUrl) {
        cacheMediaUrl(record.id, record.dataUrl);
      }
      resolve();
    };
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function getMediaRecord(id) {
  const cached = mediaDataUrlCache.get(id);
  if (cached) {
    return { id, dataUrl: cached };
  }
  const db = await getMediaDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(MEDIA_STORE_NAME, "readonly");
    const request = transaction.objectStore(MEDIA_STORE_NAME).get(id);
    request.onsuccess = () => {
      const record = request.result;
      if (record?.dataUrl) {
        cacheMediaUrl(id, record.dataUrl);
      }
      resolve(record);
    };
    request.onerror = () => reject(request.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getDataUrlMimeType(dataUrl) {
  const match = dataUrl.match(/^data:([^;,]+)[;,]/);
  return match?.[1] || "";
}

export async function saveMediaFile(file) {
  const dataUrl = await readFileAsDataUrl(file);
  const id = crypto.randomUUID();
  await putMediaRecord({ id, dataUrl, name: file.name, type: file.type });
  return `${MEDIA_REF_PREFIX}${id}`;
}

async function saveDataUrlMedia(dataUrl) {
  const id = crypto.randomUUID();
  await putMediaRecord({ id, dataUrl, name: "imported-media", type: getDataUrlMimeType(dataUrl) });
  return `${MEDIA_REF_PREFIX}${id}`;
}

export function isIndexedDbMediaRef(value) {
  return typeof value === "string" && value.startsWith(MEDIA_REF_PREFIX);
}

function isDataUrl(value) {
  return typeof value === "string" && value.startsWith("data:");
}

export async function inlineGameMediaRefs(gameState) {
  const draft = structuredClone(gameState);
  await updateGameMediaRefs(draft, async (value) => {
    if (!isIndexedDbMediaRef(value)) {
      return value;
    }

    const record = await getMediaRecord(value.slice(MEDIA_REF_PREFIX.length));
    return record?.dataUrl || value;
  });
  return draft;
}

export async function storeInlineGameMediaRefs(gameState) {
  const draft = structuredClone(gameState);
  await updateGameMediaRefs(draft, async (value) => (isDataUrl(value) ? saveDataUrlMedia(value) : value));
  return draft;
}

async function updateGameMediaRefs(gameState, resolveMediaRef) {
  if (!gameState || typeof gameState !== "object") {
    return;
  }

  const categoryQuestions = Array.isArray(gameState.categories)
    ? gameState.categories.flatMap((category) => (Array.isArray(category?.questions) ? category.questions : []))
    : [];
  const finalQuestions = Array.isArray(gameState.finalRound?.questions) ? gameState.finalRound.questions : [];

  await Promise.all(
    [...categoryQuestions, ...finalQuestions].flatMap((question) =>
      MEDIA_FIELD_NAMES.map(async (fieldName) => {
        if (!question || typeof question[fieldName] !== "string") {
          return;
        }
        question[fieldName] = await resolveMediaRef(question[fieldName]);
      }),
    ),
  );
}

function resolveInitialMediaUrl(value) {
  if (!value) return "";
  if (!isIndexedDbMediaRef(value)) return value;
  return mediaDataUrlCache.get(value.slice(MEDIA_REF_PREFIX.length)) || "";
}

export function useMediaUrl(value) {
  const [mediaUrl, setMediaUrl] = useState(() => resolveInitialMediaUrl(value));

  useEffect(() => {
    if (!value) {
      setMediaUrl("");
      return undefined;
    }
    if (!isIndexedDbMediaRef(value)) {
      setMediaUrl(value);
      return undefined;
    }

    const id = value.slice(MEDIA_REF_PREFIX.length);
    const cached = mediaDataUrlCache.get(id);
    if (cached) {
      setMediaUrl(cached);
      return undefined;
    }

    let isMounted = true;
    getMediaRecord(id)
      .then((record) => {
        if (isMounted) {
          setMediaUrl(record?.dataUrl || "");
        }
      })
      .catch((error) => {
        console.error("Could not load media", error);
        if (isMounted) {
          setMediaUrl("");
        }
      });

    return () => {
      isMounted = false;
    };
  }, [value]);

  return mediaUrl;
}
