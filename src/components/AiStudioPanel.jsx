import { useState, useMemo, useEffect, useRef } from 'react';
import { useSettings } from '../settingsStore.js';
import {
  analyzeHostStyle,
  generateFullTriviaGame,
  generateSingleCategory,
  rewriteSingleQuestion,
  factCheckTriviaQuestions,
} from '../utils/ai.js';
import {
  loadAiStudioData,
  loadAiStudioDataAsync,
  saveAiStudioDataAsync,
  supportsDirectoryPicker,
  saveLinkedFolderHandle,
  loadLinkedFolderHandle,
  clearLinkedFolderHandle,
  ensureDirectoryReadPermission,
  isSpreadsheetFileName,
  collectSpreadsheetsFromDirectoryHandle,
  shouldSkipUnchangedFile,
  mergeSyncedArchiveGames,
  extractArchiveGameFromBoardState,
  extractArchiveGameFromSpreadsheetRows,
  getArchiveStats,
  sampleStyleExamples,
  getAvoidAnswersList,
} from '../utils/aiStudioStore.js';

const THEME_PRESETS = [
  'General Pub Mix',
  '80s & 90s Pop Culture',
  'Movies & Music',
  'Sports & Geography',
  'Science & Nature',
  'Holiday Party',
];

export default function AiStudioPanel({ state, updateState, onOpenSettings, onSwitchToBoard }) {
  const { settings, serverAiConfigured } = useSettings();
  const [studioData, setStudioData] = useState(() => loadAiStudioData());
  const [activeTab, setActiveTab] = useState('generate');

  // Generate tab state
  const [theme, setTheme] = useState('General Pub Mix');
  const [difficulty, setDifficulty] = useState('Standard Pub');
  const [customCategoryTitles, setCustomCategoryTitles] = useState(['', '', '', '', '', '']);
  const [draftGame, setDraftGame] = useState(null);
  const [draftTab, setDraftTab] = useState(0); // 0..5 or 'final'
  const [resetBoardOnLoad, setResetBoardOnLoad] = useState(true);
  const [factChecks, setFactChecks] = useState({});

  // Loading & status messages
  const [isGeneratingGame, setIsGeneratingGame] = useState(false);
  const [isRegeneratingCat, setIsRegeneratingCat] = useState(false);
  const [rewritingKey, setRewritingKey] = useState(null);
  const [isFactChecking, setIsFactChecking] = useState(false);
  const [isAnalyzingStyle, setIsAnalyzingStyle] = useState(false);
  const [isSyncingFolder, setIsSyncingFolder] = useState(false);
  const [folderSyncProgress, setFolderSyncProgress] = useState(null);
  const [linkedFolderHandle, setLinkedFolderHandle] = useState(null);
  const [archiveSearch, setArchiveSearch] = useState('');
  const [statusNotice, setStatusNotice] = useState(null);
  const [errorNotice, setErrorNotice] = useState(null);
  const studioDataRef = useRef(studioData);
  studioDataRef.current = studioData;

  const stats = useMemo(() => getArchiveStats(studioData.archive), [studioData.archive]);
  const hasApiKey = Boolean(settings?.aiApiKey?.trim()) || serverAiConfigured;
  const canLinkFolder = useMemo(() => supportsDirectoryPicker(), []);
  const filteredArchive = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    if (!q) return studioData.archive;
    return studioData.archive.filter((g) => (g.name || '').toLowerCase().includes(q));
  }, [studioData.archive, archiveSearch]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [idbData, handle] = await Promise.all([
        loadAiStudioDataAsync(),
        loadLinkedFolderHandle(),
      ]);
      if (!active) return;
      setStudioData(idbData);
      if (handle) setLinkedFolderHandle(handle);
    })();
    return () => {
      active = false;
    };
  }, []);

  function persistStudio(updater) {
    setStudioData((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveAiStudioDataAsync(next);
      return next;
    });
  }

  function clearAlerts() {
    setStatusNotice(null);
    setErrorNotice(null);
  }

  async function handleGenerateFullGame() {
    if (!hasApiKey) {
      setErrorNotice('Please add your Google Gemini API Key in Settings first.');
      return;
    }
    clearAlerts();
    setIsGeneratingGame(true);
    try {
      const examples = sampleStyleExamples(studioData.archive, 24);
      const avoidAnswers = getAvoidAnswersList(studioData.archive, state, 180);
      const generated = await generateFullTriviaGame(settings.aiApiKey, {
        theme,
        difficulty,
        customCategoryTitles,
        styleProfile: studioData.styleProfile,
        customInstructions: studioData.customInstructions,
        examples,
        avoidAnswers,
      });
      setDraftGame(generated);
      setDraftTab(0);
      setFactChecks({});
      setStatusNotice('Generated a full 44-question game draft! Review or tweak below before loading onto the board.');
    } catch (err) {
      console.error(err);
      setErrorNotice(err.message);
    } finally {
      setIsGeneratingGame(false);
    }
  }

  async function handleRegenerateDraftCategory(catIdx) {
    if (!draftGame || !hasApiKey) return;
    clearAlerts();
    setIsRegeneratingCat(true);
    try {
      const currentCat = draftGame.categories[catIdx];
      const existingTitles = draftGame.categories.map((c, idx) => (idx === catIdx ? '' : c.title));
      const draftAnswers = draftGame.categories.flatMap((c) => c.questions.map((q) => q.answer));
      const avoidAnswers = [...new Set([...getAvoidAnswersList(studioData.archive, state, 140), ...draftAnswers])];
      const examples = sampleStyleExamples(studioData.archive, 20);

      const newCat = await generateSingleCategory(settings.aiApiKey, {
        categoryTitle: customCategoryTitles[catIdx]?.trim() || '',
        theme,
        difficulty,
        existingCategoryTitles: existingTitles,
        styleProfile: studioData.styleProfile,
        customInstructions: studioData.customInstructions,
        examples,
        avoidAnswers,
      });

      setDraftGame((prev) => {
        if (!prev) return prev;
        const nextCats = [...prev.categories];
        nextCats[catIdx] = newCat;
        return { ...prev, categories: nextCats };
      });
      setFactChecks((prev) => {
        const copy = { ...prev };
        Object.keys(copy).forEach((k) => {
          if (k.startsWith(`cat-${catIdx}-`)) delete copy[k];
        });
        return copy;
      });
      setStatusNotice(`Regenerated Category ${catIdx + 1}: "${newCat.title}" (replaced "${currentCat.title}").`);
    } catch (err) {
      setErrorNotice(err.message);
    } finally {
      setIsRegeneratingCat(false);
    }
  }

  async function handleRewriteDraftQuestion(catIdx, qIdx, instruction) {
    if (!draftGame || !hasApiKey) return;
    const key = `cat-${catIdx}-q-${qIdx}`;
    clearAlerts();
    setRewritingKey(key);
    try {
      const cat = draftGame.categories[catIdx];
      const q = cat.questions[qIdx];
      const draftAnswers = draftGame.categories.flatMap((c) => c.questions.map((item) => item.answer));
      const avoidAnswers = [...new Set([...getAvoidAnswersList(studioData.archive, state, 140), ...draftAnswers])];
      const examples = sampleStyleExamples(studioData.archive, 16);

      const updated = await rewriteSingleQuestion(settings.aiApiKey, {
        categoryTitle: cat.title,
        value: q.value,
        currentPrompt: q.prompt,
        currentAnswer: q.answer,
        currentNotes: q.notes,
        instruction,
        styleProfile: studioData.styleProfile,
        customInstructions: studioData.customInstructions,
        examples,
        avoidAnswers,
      });

      setDraftGame((prev) => {
        if (!prev) return prev;
        const nextCats = prev.categories.map((c, ci) =>
          ci !== catIdx
            ? c
            : {
                ...c,
                questions: c.questions.map((item, qi) =>
                  qi !== qIdx ? item : { ...item, ...updated },
                ),
              },
        );
        return { ...prev, categories: nextCats };
      });
      setFactChecks((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    } catch (err) {
      setErrorNotice(err.message);
    } finally {
      setRewritingKey(null);
    }
  }

  async function handleFactCheckDraft() {
    if (!draftGame || !hasApiKey) return;
    clearAlerts();
    setIsFactChecking(true);
    try {
      const batch = [];
      draftGame.categories.forEach((cat, cIdx) => {
        cat.questions.forEach((q, qIdx) => {
          if (q.prompt && q.answer) {
            batch.push({
              id: `cat-${cIdx}-q-${qIdx}`,
              category: cat.title,
              value: q.value,
              prompt: q.prompt,
              answer: q.answer,
            });
          }
        });
      });
      draftGame.finalQuestions.forEach((fq, fIdx) => {
        if (fq.prompt && fq.answer) {
          batch.push({
            id: `final-${fIdx}`,
            category: fq.title,
            value: 'FINAL',
            prompt: fq.prompt,
            answer: fq.answer,
          });
        }
      });

      const results = await factCheckTriviaQuestions(settings.aiApiKey, batch);
      const map = {};
      results.forEach((r) => {
        if (r?.id) map[r.id] = r;
      });
      setFactChecks(map);
      const okCount = results.filter((r) => r.status === 'ok').length;
      const flaggedCount = results.length - okCount;
      setStatusNotice(`Fact-check complete: ${okCount} OK${flaggedCount > 0 ? ` • ${flaggedCount} Flagged for review` : ' • All clues verified!'}`);
    } catch (err) {
      setErrorNotice(err.message);
    } finally {
      setIsFactChecking(false);
    }
  }

  function applySuggestedFix(id) {
    const check = factChecks[id];
    if (!check || !draftGame) return;

    if (id.startsWith('final-')) {
      const fIdx = Number(id.replace('final-', ''));
      setDraftGame((prev) => {
        if (!prev) return prev;
        const nextFinals = prev.finalQuestions.map((fq, idx) =>
          idx !== fIdx
            ? fq
            : {
                ...fq,
                prompt: check.suggestedPrompt || fq.prompt,
                answer: check.suggestedAnswer || fq.answer,
              },
        );
        return { ...prev, finalQuestions: nextFinals };
      });
    } else {
      const match = id.match(/^cat-(\d+)-q-(\d+)$/);
      if (match) {
        const cIdx = Number(match[1]);
        const qIdx = Number(match[2]);
        setDraftGame((prev) => {
          if (!prev) return prev;
          const nextCats = prev.categories.map((cat, ci) =>
            ci !== cIdx
              ? cat
              : {
                  ...cat,
                  questions: cat.questions.map((q, qi) =>
                    qi !== qIdx
                      ? q
                      : {
                          ...q,
                          prompt: check.suggestedPrompt || q.prompt,
                          answer: check.suggestedAnswer || q.answer,
                        },
                  ),
                },
          );
          return { ...prev, categories: nextCats };
        });
      }
    }

    setFactChecks((prev) => ({
      ...prev,
      [id]: { ...check, status: 'ok', issue: '' },
    }));
  }

  function handleLoadSingleDraftCategory(catIdx) {
    if (!draftGame) return;
    const draftCat = draftGame.categories[catIdx];
    if (!draftCat) return;

    updateState((draft) => {
      const targetCat = draft.categories?.[catIdx];
      if (!targetCat) return draft;
      targetCat.title = draftCat.title;
      if (resetBoardOnLoad) {
        targetCat.titleRevealed = false;
      }
      targetCat.questions.forEach((q, qIdx) => {
        const src = draftCat.questions[qIdx];
        if (!src) return;
        q.text = src.prompt;
        q.answer = src.answer;
        q.notes = src.notes || '';
        if (resetBoardOnLoad) {
          q.answered = false;
          q.awardedTeamIds = [];
          q.awardedPoints = {};
        }
      });
      return draft;
    });
    setStatusNotice(`Loaded "${draftCat.title}" into Category ${catIdx + 1} on the live board (Ctrl+Z to undo).`);
  }

  function handleLoadFullGameOntoBoard() {
    if (!draftGame) return;

    updateState((draft) => {
      draftGame.categories.forEach((draftCat, cIdx) => {
        const targetCat = draft.categories?.[cIdx];
        if (!targetCat) return;
        targetCat.title = draftCat.title;
        if (resetBoardOnLoad) {
          targetCat.titleRevealed = false;
        }
        targetCat.questions.forEach((q, qIdx) => {
          const src = draftCat.questions[qIdx];
          if (!src) return;
          q.text = src.prompt;
          q.answer = src.answer;
          q.notes = src.notes || '';
          if (resetBoardOnLoad) {
            q.answered = false;
            q.awardedTeamIds = [];
            q.awardedPoints = {};
          }
        });
      });

      draftGame.finalQuestions.forEach((fq, fIdx) => {
        const targetFq = draft.finalRound?.questions?.[fIdx];
        if (!targetFq) return;
        targetFq.title = fq.title;
        targetFq.text = fq.prompt;
        targetFq.answer = fq.answer;
        targetFq.notes = fq.notes || '';
        if (resetBoardOnLoad) {
          targetFq.wagers = {};
          targetFq.correctTeamIds = [];
        }
      });

      if (resetBoardOnLoad) {
        draft.activeQuestion = null;
        draft.awardMoment = null;
        draft.submittedAnswers = {};
        draft.finalWagersSubmitted = {};
        draft.displayCategoryIndex = 0;
        draft.displayView = 'board';
        draft.teams.forEach((t) => {
          t.tb = 0;
          t.dbl = 0;
          t.doubleTapStatus = 'ready';
          t.doubleTapCategoryIndex = null;
          t.rounds = [0, 0, 0, 0, 0, 0];
          t.f1 = 0;
          t.f2 = 0;
          t.boost = 0;
        });
      }
      return draft;
    });

    setStatusNotice('Full AI game loaded onto the live board!');
    if (onSwitchToBoard) onSwitchToBoard();
  }

  // --- Training & Archive Handlers ---

  function handleLearnCurrentBoard() {
    clearAlerts();
    const snapshot = extractArchiveGameFromBoardState(state);
    if (!snapshot) {
      setErrorNotice('No completed questions found on the current board to learn from.');
      return;
    }
    persistStudio((prev) => ({
      ...prev,
      archive: [snapshot, ...prev.archive],
    }));
    const count = getArchiveStats([snapshot]).totalQuestions;
    setStatusNotice(`Added "${snapshot.name}" (${count} questions) to your style & no-repeat archive.`);
  }

  async function syncSpreadsheetEntries(entries, folderLabel = '') {
    const spreadsheetEntries = (entries || []).filter((item) => isSpreadsheetFileName(item.name || item.relativePath));
    if (spreadsheetEntries.length === 0) {
      setErrorNotice('No Excel (.xlsx / .xls) or CSV spreadsheets were found in that folder or its subfolders.');
      return;
    }

    clearAlerts();
    setIsSyncingFolder(true);
    setFolderSyncProgress({ current: 0, total: spreadsheetEntries.length, file: '' });

    try {
      const XLSX = await import('xlsx');
      const currentArchive = studioDataRef.current.archive || [];
      const parsedGames = [];
      let skippedUnchanged = 0;
      let skippedEmpty = 0;

      for (let i = 0; i < spreadsheetEntries.length; i += 1) {
        const entry = spreadsheetEntries[i];
        const sourcePath = (entry.relativePath || entry.name || '').replace(/\\/g, '/');
        setFolderSyncProgress({ current: i + 1, total: spreadsheetEntries.length, file: sourcePath });

        if (shouldSkipUnchangedFile(currentArchive, sourcePath, entry.lastModified)) {
          skippedUnchanged += 1;
          continue;
        }

        try {
          const buffer = await entry.file.arrayBuffer();
          const workbook = XLSX.read(buffer, { type: 'array' });
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
          const extracted = extractArchiveGameFromSpreadsheetRows(rows, entry.name, {
            sourcePath,
            sourceModifiedAt: entry.lastModified || 0,
          });
          if (extracted) {
            parsedGames.push(extracted);
          } else {
            skippedEmpty += 1;
          }
        } catch (fileErr) {
          console.warn(`Could not parse spreadsheet "${sourcePath}":`, fileErr);
          skippedEmpty += 1;
        }
      }

      const merged = mergeSyncedArchiveGames(currentArchive, parsedGames);
      const nextMeta = folderLabel
        ? {
            name: folderLabel,
            lastSyncedAt: Date.now(),
            fileCount: spreadsheetEntries.length,
          }
        : studioDataRef.current.linkedFolderMeta;

      persistStudio((prev) => ({
        ...prev,
        archive: merged.archive,
        linkedFolderMeta: nextMeta,
      }));

      const totalNewQ = getArchiveStats(parsedGames).totalQuestions;
      const parts = [];
      if (merged.added > 0) parts.push(`${merged.added} new`);
      if (merged.updated > 0) parts.push(`${merged.updated} updated`);
      if (skippedUnchanged > 0) parts.push(`${skippedUnchanged} unchanged skipped`);
      if (skippedEmpty > 0) parts.push(`${skippedEmpty} non-trivia/empty ignored`);

      const prefix = folderLabel ? `Synced "${folderLabel}"` : 'Folder import complete';
      const detail = parts.length > 0 ? parts.join(' • ') : 'Everything is already up to date';
      setStatusNotice(
        `${prefix}: ${detail}${totalNewQ > 0 ? ` (${totalNewQ} questions parsed)` : ''}.`,
      );
    } catch (err) {
      console.error(err);
      setErrorNotice('Could not complete folder spreadsheet sync.');
    } finally {
      setIsSyncingFolder(false);
      setFolderSyncProgress(null);
    }
  }

  async function handleLinkTriviaFolder() {
    if (!supportsDirectoryPicker()) {
      setErrorNotice('Your browser does not support persistent folder linking. Use "Import Folder (Subfolders)" instead.');
      return;
    }
    clearAlerts();
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
      await saveLinkedFolderHandle(dirHandle);
      setLinkedFolderHandle(dirHandle);
      await handleSyncLinkedFolder(dirHandle);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.error(err);
      setErrorNotice('Could not link the selected folder.');
    }
  }

  async function handleSyncLinkedFolder(overrideHandle = null) {
    const handle = overrideHandle || linkedFolderHandle;
    if (!handle) {
      setErrorNotice('No linked folder found. Click "Link Trivia Folder" to choose your Google Drive Trivia folder.');
      return;
    }
    clearAlerts();
    try {
      const granted = await ensureDirectoryReadPermission(handle);
      if (!granted) {
        setErrorNotice('Folder read permission was denied. Click "Sync Folder Now" again to grant access.');
        return;
      }
      setIsSyncingFolder(true);
      setFolderSyncProgress({ current: 0, total: 0, file: 'Scanning subfolders...' });
      const entries = await collectSpreadsheetsFromDirectoryHandle(handle);
      await syncSpreadsheetEntries(entries, handle.name || 'Linked Folder');
    } catch (err) {
      console.error(err);
      setIsSyncingFolder(false);
      setFolderSyncProgress(null);
      setErrorNotice('Could not read the linked folder. If it was moved or renamed, click "Change Folder".');
    }
  }

  async function handleUnlinkFolder() {
    await clearLinkedFolderHandle();
    setLinkedFolderHandle(null);
    persistStudio((prev) => ({ ...prev, linkedFolderMeta: null }));
    setStatusNotice('Unlinked trivia folder. Your already-imported archive games remain saved in IndexedDB.');
  }

  async function handleImportFolderInput(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    const firstPath = files[0]?.webkitRelativePath || '';
    const rootFolderName = firstPath.includes('/') ? firstPath.split('/')[0] : 'Selected Folder';
    const entries = files.map((file) => {
      const rawRel = file.webkitRelativePath || file.name;
      // Strip top-level folder prefix so paths match DirectoryHandle relativePath format
      const trimmedRel = rawRel.includes('/') ? rawRel.split('/').slice(1).join('/') : rawRel;
      return {
        file,
        name: file.name,
        relativePath: trimmedRel || file.name,
        lastModified: file.lastModified || 0,
      };
    });
    await syncSpreadsheetEntries(entries, rootFolderName);
    event.target.value = '';
  }

  async function handleImportArchiveSpreadsheets(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    const entries = files.map((file) => ({
      file,
      name: file.name,
      relativePath: file.name,
      lastModified: file.lastModified || 0,
    }));
    await syncSpreadsheetEntries(entries, '');
    event.target.value = '';
  }

  async function handleImportArchiveJson(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    clearAlerts();

    try {
      const importedGames = [];
      let importedStyleProfile = null;
      let importedInstructions = null;

      for (const file of files) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed?.archive)) {
          importedGames.push(...parsed.archive);
          if (parsed.styleProfile) importedStyleProfile = parsed.styleProfile;
          if (parsed.customInstructions) importedInstructions = parsed.customInstructions;
        } else {
          const extracted = extractArchiveGameFromBoardState(parsed, file.name.replace(/\.json$/i, ''));
          if (extracted) importedGames.push(extracted);
        }
      }

      if (importedGames.length === 0 && !importedStyleProfile) {
        setErrorNotice('No valid questions or style backup found in the selected JSON file(s).');
      } else {
        persistStudio((prev) => ({
          styleProfile: importedStyleProfile ?? prev.styleProfile,
          customInstructions: importedInstructions ?? prev.customInstructions,
          archive: [...importedGames, ...prev.archive],
        }));
        setStatusNotice(`Imported ${importedGames.length} archived game(s) from JSON.`);
      }
    } catch (err) {
      console.error(err);
      setErrorNotice('Could not read the selected JSON file(s).');
    }
    event.target.value = '';
  }

  async function handleAnalyzeStyle() {
    if (!hasApiKey) {
      setErrorNotice('Please add your Google Gemini API Key in Settings first.');
      return;
    }
    clearAlerts();
    setIsAnalyzingStyle(true);
    try {
      let samples = sampleStyleExamples(studioData.archive, 48);
      if (samples.length === 0) {
        const currentSnap = extractArchiveGameFromBoardState(state, 'Current Board');
        if (currentSnap) {
          samples = sampleStyleExamples([currentSnap], 48);
        }
      }
      const profile = await analyzeHostStyle(settings.aiApiKey, samples);
      persistStudio((prev) => ({
        ...prev,
        styleProfile: profile,
      }));
      setStatusNotice('Analyzed your trivia questions and updated your Host Style Profile!');
    } catch (err) {
      setErrorNotice(err.message);
    } finally {
      setIsAnalyzingStyle(false);
    }
  }

  function handleExportStyleBackup() {
    const blob = new Blob([JSON.stringify(studioData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tnt-ai-style-backup.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  const factCheckEntries = Object.values(factChecks);
  const flaggedFactCount = factCheckEntries.filter((f) => f.status !== 'ok').length;

  return (
    <section className="panel panel-wide admin-workspace-panel ai-studio-panel">
      <div className="panel-header">
        <div>
          <p className="section-label">Gemini 2.5 Authoring</p>
          <h2>✨ AI Game Studio</h2>
        </div>
        <div className="ai-studio-tabs">
          <button
            type="button"
            className={activeTab === 'generate' ? 'primary-button' : 'ghost-button'}
            onClick={() => setActiveTab('generate')}
          >
            🎬 Generate Game
          </button>
          <button
            type="button"
            className={activeTab === 'train' ? 'primary-button' : 'ghost-button'}
            onClick={() => setActiveTab('train')}
          >
            🧠 Train Style &amp; Archive ({stats.totalQuestions})
          </button>
        </div>
      </div>

      {!hasApiKey && (
        <div className="ai-alert warning">
          <div>
            <strong>Gemini API Key Required</strong>
            <p>Add your Google Gemini API key in Settings to analyze your past games and generate new trivia nights.</p>
          </div>
          <button type="button" className="primary-button" onClick={onOpenSettings}>
            Open Settings
          </button>
        </div>
      )}

      {errorNotice && (
        <div className="ai-alert error">
          <span>{errorNotice}</span>
          <button type="button" className="tiny-button" onClick={() => setErrorNotice(null)}>Dismiss</button>
        </div>
      )}

      {statusNotice && (
        <div className="ai-alert success">
          <span>{statusNotice}</span>
          <button type="button" className="tiny-button" onClick={() => setStatusNotice(null)}>Dismiss</button>
        </div>
      )}

      {activeTab === 'generate' ? (
        <div className="ai-studio-body">
          <div className="final-team-card ai-generator-config">
            <div className="ai-config-top">
              <label className="final-question-editor" style={{ flex: 2 }}>
                <span className="mini-label">Game Theme / Vibe</span>
                <input
                  type="text"
                  value={theme}
                  onChange={(e) => setTheme(e.target.value)}
                  placeholder="e.g. General Pub Trivia, 90s Nostalgia, Halloween Bash..."
                />
              </label>

              <label className="final-question-editor" style={{ flex: 1 }}>
                <span className="mini-label">Crowd Difficulty</span>
                <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                  <option value="Casual / Friendly">Casual / Friendly</option>
                  <option value="Standard Pub">Standard Pub</option>
                  <option value="Challenging / Hardcore">Challenging / Hardcore</option>
                </select>
              </label>
            </div>

            <div className="ai-preset-chips">
              {THEME_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`tiny-button${theme === preset ? ' primary-button' : ''}`}
                  onClick={() => setTheme(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div>
              <span className="mini-label">Optional Category Titles (leave blank for AI to invent)</span>
              <div className="ai-custom-cats-grid">
                {customCategoryTitles.map((val, idx) => (
                  <input
                    key={idx}
                    type="text"
                    value={val}
                    placeholder={`Category ${idx + 1} (AI decides)`}
                    onChange={(e) => {
                      const next = [...customCategoryTitles];
                      next[idx] = e.target.value;
                      setCustomCategoryTitles(next);
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="ai-generate-bar">
              <div className="ai-memory-badges">
                <span className="status-badge">
                  {studioData.styleProfile ? '✓ Style Profile Active' : 'No Style Profile Yet'}
                </span>
                <span className="status-badge">
                  🛡️ {stats.totalQuestions} Archived Clues Avoided
                </span>
              </div>
              <button
                type="button"
                className="primary-button"
                onClick={handleGenerateFullGame}
                disabled={isGeneratingGame || !hasApiKey}
              >
                {isGeneratingGame ? '⏳ Writing 44 Questions...' : '✨ Generate Full 44-Question Game'}
              </button>
            </div>
          </div>

          {draftGame && (
            <div className="final-team-card ai-draft-workspace">
              <div className="ai-draft-toolbar">
                <div className="ai-draft-tabs">
                  {draftGame.categories.map((cat, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={draftTab === idx ? 'primary-button' : 'tiny-button'}
                      onClick={() => setDraftTab(idx)}
                    >
                      C{idx + 1}: {cat.title.slice(0, 16)}{cat.title.length > 16 ? '…' : ''}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={draftTab === 'final' ? 'primary-button' : 'tiny-button'}
                    onClick={() => setDraftTab('final')}
                  >
                    🔥 Final Round
                  </button>
                </div>

                <div className="hero-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleFactCheckDraft}
                    disabled={isFactChecking || !hasApiKey}
                  >
                    {isFactChecking ? '⏳ Checking...' : '🛡️ Fact-Check Draft'}
                  </button>
                  {factCheckEntries.length > 0 && (
                    <span className={`status-badge${flaggedFactCount === 0 ? ' live' : ''}`}>
                      {factCheckEntries.length - flaggedFactCount} OK • {flaggedFactCount} Flagged
                    </span>
                  )}
                  <label className="checkbox-row" style={{ cursor: 'pointer', fontSize: '0.85rem' }}>
                    <input
                      type="checkbox"
                      checked={resetBoardOnLoad}
                      onChange={(e) => setResetBoardOnLoad(e.target.checked)}
                    />
                    Reset asked &amp; scores
                  </label>
                  <button type="button" className="primary-button" onClick={handleLoadFullGameOntoBoard}>
                    🚀 Load Full Game onto Board
                  </button>
                </div>
              </div>

              {draftTab !== 'final' && draftGame.categories[draftTab] ? (
                <div className="ai-draft-category-editor">
                  <div className="ai-draft-cat-header">
                    <label className="final-question-editor" style={{ flex: 1 }}>
                      <span className="mini-label">Category {draftTab + 1} Title</span>
                      <input
                        type="text"
                        value={draftGame.categories[draftTab].title}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraftGame((prev) => {
                            if (!prev) return prev;
                            const nextCats = prev.categories.map((c, idx) =>
                              idx === draftTab ? { ...c, title: val } : c,
                            );
                            return { ...prev, categories: nextCats };
                          });
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => handleRegenerateDraftCategory(draftTab)}
                      disabled={isRegeneratingCat || !hasApiKey}
                    >
                      {isRegeneratingCat ? '⏳ Rewriting...' : '🔄 Regenerate Category'}
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => handleLoadSingleDraftCategory(draftTab)}
                    >
                      📥 Load Category → Slot {draftTab + 1}
                    </button>
                  </div>

                  <div className="ai-draft-questions-list">
                    {draftGame.categories[draftTab].questions.map((q, qIdx) => {
                      const checkId = `cat-${draftTab}-q-${qIdx}`;
                      const check = factChecks[checkId];
                      const isRowBusy = rewritingKey === checkId;
                      return (
                        <div key={qIdx} className="ai-draft-question-row">
                          <div className="ai-draft-q-meta">
                            <span className={`viewer-badge${q.kind === 'booster' ? ' answer-badge' : ''}`}>
                              {q.value === 'BOOST' ? '⚡ BOOST' : `${q.value} pts`}
                            </span>
                            <div className="ai-row-actions">
                              <button
                                type="button"
                                className="tiny-button"
                                disabled={isRowBusy || !hasApiKey}
                                onClick={() => handleRewriteDraftQuestion(draftTab, qIdx, 'Write a completely fresh, creative trivia question for this category and point value.')}
                              >
                                {isRowBusy ? '⏳' : '✨ New'}
                              </button>
                              <button
                                type="button"
                                className="tiny-button"
                                disabled={isRowBusy || !hasApiKey}
                                onClick={() => handleRewriteDraftQuestion(draftTab, qIdx, 'Rewrite this clue or replace it so it is slightly easier and more accessible for pub players.')}
                              >
                                Easier
                              </button>
                              <button
                                type="button"
                                className="tiny-button"
                                disabled={isRowBusy || !hasApiKey}
                                onClick={() => handleRewriteDraftQuestion(draftTab, qIdx, 'Rewrite this clue or replace it so it is noticeably harder and worthy of a higher point slot.')}
                              >
                                Harder
                              </button>
                            </div>
                          </div>

                          <div className="ai-draft-q-inputs">
                            <input
                              type="text"
                              value={q.prompt}
                              placeholder="Question prompt..."
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftGame((prev) => {
                                  if (!prev) return prev;
                                  const nextCats = prev.categories.map((c, ci) =>
                                    ci !== draftTab
                                      ? c
                                      : {
                                          ...c,
                                          questions: c.questions.map((item, qi) =>
                                            qi === qIdx ? { ...item, prompt: val } : item,
                                          ),
                                        },
                                  );
                                  return { ...prev, categories: nextCats };
                                });
                              }}
                            />
                            <input
                              type="text"
                              value={q.answer}
                              placeholder="Answer..."
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftGame((prev) => {
                                  if (!prev) return prev;
                                  const nextCats = prev.categories.map((c, ci) =>
                                    ci !== draftTab
                                      ? c
                                      : {
                                          ...c,
                                          questions: c.questions.map((item, qi) =>
                                            qi === qIdx ? { ...item, answer: val } : item,
                                          ),
                                        },
                                  );
                                  return { ...prev, categories: nextCats };
                                });
                              }}
                            />
                            <input
                              type="text"
                              value={q.notes}
                              placeholder="Private host notes..."
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftGame((prev) => {
                                  if (!prev) return prev;
                                  const nextCats = prev.categories.map((c, ci) =>
                                    ci !== draftTab
                                      ? c
                                      : {
                                          ...c,
                                          questions: c.questions.map((item, qi) =>
                                            qi === qIdx ? { ...item, notes: val } : item,
                                          ),
                                        },
                                  );
                                  return { ...prev, categories: nextCats };
                                });
                              }}
                            />
                          </div>

                          {check && check.status !== 'ok' && (
                            <div className={`ai-fact-banner ${check.status}`}>
                              <span>
                                <strong>{check.status === 'error' ? '⚠️ Error:' : '🔍 Review:'}</strong> {check.issue}
                                {check.suggestedAnswer && ` Suggested Answer: "${check.suggestedAnswer}"`}
                              </span>
                              {(check.suggestedPrompt || check.suggestedAnswer) && (
                                <button
                                  type="button"
                                  className="tiny-button"
                                  onClick={() => applySuggestedFix(checkId)}
                                >
                                  Apply Fix
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="ai-draft-questions-list">
                  {draftGame.finalQuestions.map((fq, fIdx) => {
                    const checkId = `final-${fIdx}`;
                    const check = factChecks[checkId];
                    return (
                      <div key={fIdx} className="ai-draft-question-row">
                        <span className="viewer-badge">Final Question {fIdx + 1}</span>
                        <div className="ai-draft-q-inputs final">
                          <input
                            type="text"
                            value={fq.title}
                            placeholder="Final Category Title..."
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftGame((prev) => ({
                                ...prev,
                                finalQuestions: prev.finalQuestions.map((item, idx) =>
                                  idx === fIdx ? { ...item, title: val } : item,
                                ),
                              }));
                            }}
                          />
                          <input
                            type="text"
                            value={fq.prompt}
                            placeholder="Final Question Prompt..."
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftGame((prev) => ({
                                ...prev,
                                finalQuestions: prev.finalQuestions.map((item, idx) =>
                                  idx === fIdx ? { ...item, prompt: val } : item,
                                ),
                              }));
                            }}
                          />
                          <input
                            type="text"
                            value={fq.answer}
                            placeholder="Final Answer..."
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftGame((prev) => ({
                                ...prev,
                                finalQuestions: prev.finalQuestions.map((item, idx) =>
                                  idx === fIdx ? { ...item, answer: val } : item,
                                ),
                              }));
                            }}
                          />
                          <input
                            type="text"
                            value={fq.notes}
                            placeholder="Private host notes..."
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftGame((prev) => ({
                                ...prev,
                                finalQuestions: prev.finalQuestions.map((item, idx) =>
                                  idx === fIdx ? { ...item, notes: val } : item,
                                ),
                              }));
                            }}
                          />
                        </div>
                        {check && check.status !== 'ok' && (
                          <div className={`ai-fact-banner ${check.status}`}>
                            <span>
                              <strong>{check.status === 'error' ? '⚠️ Error:' : '🔍 Review:'}</strong> {check.issue}
                            </span>
                            {(check.suggestedPrompt || check.suggestedAnswer) && (
                              <button type="button" className="tiny-button" onClick={() => applySuggestedFix(checkId)}>
                                Apply Fix
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="ai-studio-body">
          <div className="final-team-card ai-train-toolbar">
            <div className="ai-stats-strip">
              <span className="viewer-badge">{stats.totalGames} Past Games</span>
              <span className="viewer-badge">{stats.totalCategories} Categories</span>
              <span className="viewer-badge">{stats.totalQuestions} Questions (No-Repeat Memory)</span>
              <span className="viewer-badge">💾 IndexedDB Archive</span>
            </div>

            <div className="hero-actions">
              <button type="button" className="secondary-button" onClick={handleLearnCurrentBoard} disabled={isSyncingFolder}>
                📋 Learn from Current Board
              </button>
              <label className="secondary-button file-label" htmlFor="aiArchiveSpreadsheets">
                📊 Import Spreadsheets
              </label>
              <input
                id="aiArchiveSpreadsheets"
                type="file"
                accept=".xlsx,.xls,.csv"
                multiple
                hidden
                onChange={handleImportArchiveSpreadsheets}
              />
              <label className="secondary-button file-label" htmlFor="aiArchiveJson">
                📥 Import Past Game JSONs
              </label>
              <input
                id="aiArchiveJson"
                type="file"
                accept=".json,application/json"
                multiple
                hidden
                onChange={handleImportArchiveJson}
              />
            </div>
          </div>

          <div className="final-team-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <strong>📁 Google Drive / Trivia Folder Sync (Recursive Subfolders)</strong>
                <p className="helper-text" style={{ margin: '4px 0 0' }}>
                  {linkedFolderHandle ? (
                    <>
                      Linked to <strong>{linkedFolderHandle.name}</strong>
                      {studioData.linkedFolderMeta?.lastSyncedAt && (
                        <> • Last synced {new Date(studioData.linkedFolderMeta.lastSyncedAt).toLocaleString()}</>
                      )}
                      {studioData.linkedFolderMeta?.fileCount > 0 && (
                        <> ({studioData.linkedFolderMeta.fileCount} spreadsheets tracked)</>
                      )}
                    </>
                  ) : (
                    'Point to your top-level Trivia folder (e.g. G:\\My Drive\\Trivia) to scan all subfolders and import every Excel game automatically. Unchanged files are skipped on re-sync.'
                  )}
                </p>
              </div>

              <div className="hero-actions">
                {canLinkFolder && linkedFolderHandle ? (
                  <>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => handleSyncLinkedFolder()}
                      disabled={isSyncingFolder}
                    >
                      {isSyncingFolder ? '⏳ Syncing...' : '🔄 Sync Folder Now'}
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={handleLinkTriviaFolder}
                      disabled={isSyncingFolder}
                    >
                      📂 Change Folder
                    </button>
                    <button
                      type="button"
                      className="tiny-button danger-outline-button"
                      onClick={handleUnlinkFolder}
                      disabled={isSyncingFolder}
                    >
                      Unlink
                    </button>
                  </>
                ) : (
                  <>
                    {canLinkFolder && (
                      <button
                        type="button"
                        className="primary-button"
                        onClick={handleLinkTriviaFolder}
                        disabled={isSyncingFolder}
                      >
                        {isSyncingFolder ? '⏳ Syncing...' : '📁 Link Trivia Folder'}
                      </button>
                    )}
                    <label className="secondary-button file-label" htmlFor="aiArchiveFolderFallback">
                      📂 Import Folder (Subfolders)
                    </label>
                    <input
                      id="aiArchiveFolderFallback"
                      type="file"
                      webkitdirectory=""
                      directory=""
                      multiple
                      hidden
                      onChange={handleImportFolderInput}
                    />
                  </>
                )}
              </div>
            </div>

            {isSyncingFolder && folderSyncProgress && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span className="helper-text" style={{ margin: 0 }}>
                  {folderSyncProgress.total > 0
                    ? `Scanning ${folderSyncProgress.current} / ${folderSyncProgress.total}: ${folderSyncProgress.file}`
                    : folderSyncProgress.file || 'Scanning subfolders...'}
                </span>
                {folderSyncProgress.total > 0 && (
                  <div style={{ width: '100%', height: '6px', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.round((folderSyncProgress.current / folderSyncProgress.total) * 100)}%`,
                        height: '100%',
                        background: 'var(--accent-strong)',
                        transition: 'width 0.15s ease',
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="ai-style-grid">
            <div className="final-team-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div>
                  <strong>Host Style Profile</strong>
                  <p className="helper-text" style={{ margin: '4px 0 0' }}>
                    Gemini analyzes your archived questions to capture your tone, clue length, and difficulty ramp.
                  </p>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  onClick={handleAnalyzeStyle}
                  disabled={isAnalyzingStyle || !hasApiKey}
                >
                  {isAnalyzingStyle ? '⏳ Analyzing...' : '✨ Analyze My Writing Style'}
                </button>
              </div>
              <textarea
                rows={9}
                value={studioData.styleProfile}
                placeholder="Import past trivia games above and click 'Analyze My Writing Style', or write your own style description here..."
                onChange={(e) => {
                  const val = e.target.value;
                  persistStudio((prev) => ({ ...prev, styleProfile: val }));
                }}
              />
            </div>

            <div className="final-team-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <strong>Always-On House Rules &amp; Preferences</strong>
                <p className="helper-text" style={{ margin: '4px 0 0' }}>
                  Extra rules injected every time AI generates a game, category, or clue.
                </p>
              </div>
              <textarea
                rows={9}
                value={studioData.customInstructions}
                placeholder="e.g. Keep clues PG-13 for a family crowd. Avoid obscure sports stats from before 1980. Make Boosters multi-part or picture-friendly. Put fun trivia facts in Host Notes."
                onChange={(e) => {
                  const val = e.target.value;
                  persistStudio((prev) => ({ ...prev, customInstructions: val }));
                }}
              />
            </div>
          </div>

          <div className="final-team-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
              <strong>Archived Past Games ({studioData.archive.length})</strong>
              <div className="hero-actions">
                {studioData.archive.length > 6 && (
                  <input
                    type="text"
                    value={archiveSearch}
                    onChange={(e) => setArchiveSearch(e.target.value)}
                    placeholder="Filter games by folder or name..."
                    style={{ maxWidth: '240px', padding: '6px 10px', fontSize: '0.85rem' }}
                  />
                )}
                <button type="button" className="tiny-button" onClick={handleExportStyleBackup}>
                  📤 Export Style &amp; Archive Backup
                </button>
                {studioData.archive.length > 0 && (
                  <button
                    type="button"
                    className="tiny-button danger-outline-button"
                    onClick={() => {
                      if (window.confirm('Clear all archived past games from AI memory? Your Host Style Profile text will remain.')) {
                        persistStudio((prev) => ({ ...prev, archive: [] }));
                      }
                    }}
                  >
                    🗑️ Clear Archive
                  </button>
                )}
              </div>
            </div>

            {studioData.archive.length === 0 ? (
              <p className="helper-text">
                No past games archived yet. Link your Trivia folder above, import spreadsheets/JSON exports, or snapshot your current board to teach the AI your style and prevent repeat questions.
              </p>
            ) : filteredArchive.length === 0 ? (
              <p className="helper-text">No archived games match &ldquo;{archiveSearch}&rdquo;.</p>
            ) : (
              <div className="ai-archive-list">
                {filteredArchive.map((game) => {
                  const gStats = getArchiveStats([game]);
                  return (
                    <div key={game.id} className="ai-archive-row">
                      <div>
                        <strong>{game.name}</strong>
                        <p className="helper-text" style={{ margin: '2px 0 0' }}>
                          {gStats.totalCategories} categories • {gStats.totalQuestions} questions •{' '}
                          {new Date(game.importedAt || Date.now()).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="tiny-button danger-outline-button"
                        onClick={() => {
                          persistStudio((prev) => ({
                            ...prev,
                            archive: prev.archive.filter((entry) => entry.id !== game.id),
                          }));
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
