import { STANDARD_POINT_VALUES } from '../config.js';

const GEMINI_MODEL = 'gemini-2.5-flash';

async function callGemini(apiKey, prompt, { temperature = 0.7, maxOutputTokens = 2048, jsonMode = false } = {}) {
  const manualKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  let text = '';

  if (manualKey) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(manualKey)}`;
    const generationConfig = {
      temperature,
      maxOutputTokens,
    };
    if (jsonMode) {
      generationConfig.responseMimeType = 'application/json';
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error?.message || `API Error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    const response = await fetch('/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, temperature, maxOutputTokens, jsonMode }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `API Error: ${response.status} ${response.statusText}`);
    }
    text = data.text || '';
  }

  if (!text) {
    throw new Error('Invalid response format from Gemini API.');
  }

  if (!jsonMode) {
    return text.trim();
  }

  const cleaned = text.replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();
  return JSON.parse(cleaned);
}

function buildStyleContextBlock({ styleProfile, customInstructions, examples, avoidAnswers }) {
  const parts = [];

  if (styleProfile?.trim()) {
    parts.push(`HOST WRITING STYLE PROFILE (mirror this closely):\n${styleProfile.trim()}`);
  }

  if (customInstructions?.trim()) {
    parts.push(`HOST HOUSE RULES / ALWAYS-FOLLOW INSTRUCTIONS:\n${customInstructions.trim()}`);
  }

  if (Array.isArray(examples) && examples.length > 0) {
    const formatted = examples
      .slice(0, 24)
      .map((ex) => `- [${ex.category} | ${ex.value}] Q: "${ex.prompt}" | A: "${ex.answer}"${ex.notes ? ` | Notes: "${ex.notes}"` : ''}`)
      .join('\n');
    parts.push(`REAL EXAMPLES OF THIS HOST'S PAST QUESTIONS (match their tone, clue length, and difficulty ramp):\n${formatted}`);
  }

  if (Array.isArray(avoidAnswers) && avoidAnswers.length > 0) {
    parts.push(`DO NOT REPEAT ANY OF THESE PREVIOUSLY USED ANSWERS OR CLUES:\n${avoidAnswers.slice(0, 180).join(', ')}`);
  }

  return parts.join('\n\n');
}

export function normalizeGeneratedCategory(rawCat, fallbackTitle = 'New Category') {
  const rawQuestions = Array.isArray(rawCat?.questions) ? rawCat.questions : [];
  const standardQuestions = STANDARD_POINT_VALUES.map((pts, idx) => {
    const match =
      rawQuestions.find((q) => Number(q?.value) === pts || Number(q?.points) === pts) ||
      rawQuestions[idx];
    return {
      value: pts,
      kind: 'standard',
      prompt: String(match?.prompt || match?.text || '').trim(),
      answer: String(match?.answer || '').trim(),
      notes: String(match?.notes || '').trim(),
    };
  });

  const boosterMatch =
    rawQuestions.find((q) => /^boost/i.test(String(q?.value || q?.kind || ''))) ||
    rawQuestions[6];

  return {
    title: String(rawCat?.title || fallbackTitle).trim() || fallbackTitle,
    questions: [
      ...standardQuestions,
      {
        value: 'BOOST',
        kind: 'booster',
        prompt: String(boosterMatch?.prompt || boosterMatch?.text || '').trim(),
        answer: String(boosterMatch?.answer || '').trim(),
        notes: String(boosterMatch?.notes || '').trim(),
      },
    ],
  };
}

export async function verifyTriviaAnswer(apiKey, questionPrompt, officialAnswer, teamGuess) {
  const systemPrompt = `You are an impartial trivia judge. The question is: "${questionPrompt}". The official answer is: "${officialAnswer}". A team has guessed: "${teamGuess}". Is the team's guess correct, partially correct, or incorrect? Start your response with exactly one of those three phrases. Be lenient on spelling errors and typos unless the question is explicitly testing spelling. Then, provide a very brief 1-2 sentence explanation for your ruling.`;

  try {
    return await callGemini(apiKey, systemPrompt, { temperature: 0.1, maxOutputTokens: 150, jsonMode: false });
  } catch (err) {
    throw new Error(`Verification failed: ${err.message}`);
  }
}

export async function verifyTriviaAnswersBatch(apiKey, questionPrompt, officialAnswer, answersToGrade) {
  const inputPayload = JSON.stringify(answersToGrade.map((a) => ({ id: a.id, guess: a.answer })));
  const systemPrompt = `You are an impartial trivia judge.
The question is: "${questionPrompt}".
The official answer is: "${officialAnswer}".

I will provide a JSON array of team guesses. Evaluate each guess. Be lenient on spelling errors and typos unless the question is explicitly testing spelling.
For each guess, determine if it is "correct", "partially correct", or "incorrect".

You MUST return a pure JSON array of objects with the exact following keys:
- "id": the id of the team
- "isCorrect": boolean (true if correct or partially correct, false if incorrect)
- "reason": a brief 1-sentence explanation for your ruling

Here are the guesses:
${inputPayload}`;

  try {
    const parsedArray = await callGemini(apiKey, systemPrompt, {
      temperature: 0.1,
      maxOutputTokens: 2000,
      jsonMode: true,
    });
    if (!Array.isArray(parsedArray)) {
      throw new Error('API did not return a valid JSON array.');
    }
    return parsedArray;
  } catch (err) {
    throw new Error(`Batch verification failed: ${err.message}`);
  }
}

export async function analyzeHostStyle(apiKey, examples) {
  if (!Array.isArray(examples) || examples.length === 0) {
    throw new Error('Import at least one past game or add questions to the board before analyzing style.');
  }

  const formatted = examples
    .slice(0, 48)
    .map((ex) => `[${ex.category} | ${ex.value}] Q: "${ex.prompt}" | A: "${ex.answer}"${ex.notes ? ` | Notes: "${ex.notes}"` : ''}`)
    .join('\n');

  const prompt = `You are an expert pub-trivia head writer analyzing a trivia host's personal writing style from their past questions.
Study the sample questions below and produce a clear, practical "Host Style Profile" (about 150–250 words, formatted as concise bullet points) that another trivia writer can follow to write new games that sound just like this host.

Cover:
1. Tone & Voice (e.g., conversational, witty, straightforward, punny, pop-culture heavy)
2. Question Structure & Length (average word count, hints embedded in clues, direct vs. Jeopardy-style)
3. Difficulty Progression (how 10-pt clues differ from 40–60 pt clues)
4. Booster & Final Round Style (multi-part, list-based, connection clues, or tough single facts)
5. Category Naming Style & Recurring Topics/Vibes

Past host questions:
${formatted}`;

  try {
    return await callGemini(apiKey, prompt, { temperature: 0.4, maxOutputTokens: 900, jsonMode: false });
  } catch (err) {
    throw new Error(`Style analysis failed: ${err.message}`);
  }
}

export async function generateFullTriviaGame(
  apiKey,
  {
    theme = 'General Pub Trivia Mix',
    difficulty = 'Standard Pub',
    customCategoryTitles = [],
    styleProfile = '',
    customInstructions = '',
    examples = [],
    avoidAnswers = [],
  } = {},
) {
  const lockedTitlesText = Array.from({ length: 6 }, (_, i) => {
    const t = customCategoryTitles[i];
    return t?.trim() ? `Category ${i + 1}: MUST be "${t.trim()}"` : `Category ${i + 1}: invent a creative, engaging title`;
  }).join('\n');

  const styleBlock = buildStyleContextBlock({ styleProfile, customInstructions, examples, avoidAnswers });

  const prompt = `You are an elite live pub-trivia writer creating a complete 6-category trivia game for "TNT Trivia".

GAME BRIEF:
- Theme / Vibe: ${theme || 'General Pub Trivia Mix'}
- Crowd Difficulty: ${difficulty}
- Structure: EXACTLY 6 distinct categories. Each category MUST have EXACTLY 7 questions in order:
  10 pts (very accessible warm-up), 20 pts (easy), 30 pts (medium), 40 pts (medium-hard), 50 pts (hard), 60 pts (tough pub stumper), and "BOOST" (a fun 50-point bonus/twist clue fitting the category).
- Final Round: EXACTLY 2 Final Round questions with engaging category titles and strong wager-worthy clues.
- Every question MUST be 100% factually accurate, unambiguous, have a concise official answer, and include brief private "notes" (e.g., acceptable alternate answers, pronunciation tip, or a quick fun fact for the host to read aloud).

CATEGORY PLAN:
${lockedTitlesText}

${styleBlock}

Return ONLY valid JSON matching this exact schema:
{
  "categories": [
    {
      "title": "Category Title",
      "questions": [
        { "value": 10, "prompt": "...", "answer": "...", "notes": "..." },
        { "value": 20, "prompt": "...", "answer": "...", "notes": "..." },
        { "value": 30, "prompt": "...", "answer": "...", "notes": "..." },
        { "value": 40, "prompt": "...", "answer": "...", "notes": "..." },
        { "value": 50, "prompt": "...", "answer": "...", "notes": "..." },
        { "value": 60, "prompt": "...", "answer": "...", "notes": "..." },
        { "value": "BOOST", "prompt": "...", "answer": "...", "notes": "..." }
      ]
    }
  ],
  "finalQuestions": [
    { "title": "Final Category 1", "prompt": "...", "answer": "...", "notes": "..." },
    { "title": "Final Category 2", "prompt": "...", "answer": "...", "notes": "..." }
  ]
}`;

  try {
    const raw = await callGemini(apiKey, prompt, {
      temperature: 0.75,
      maxOutputTokens: 8192,
      jsonMode: true,
    });

    const rawCats = Array.isArray(raw?.categories) ? raw.categories : [];
    const categories = Array.from({ length: 6 }, (_, idx) =>
      normalizeGeneratedCategory(rawCats[idx], customCategoryTitles[idx]?.trim() || `Category ${idx + 1}`),
    );

    const rawFinals = Array.isArray(raw?.finalQuestions) ? raw.finalQuestions : [];
    const finalQuestions = Array.from({ length: 2 }, (_, idx) => {
      const fq = rawFinals[idx] || {};
      return {
        title: String(fq.title || `Final Category ${idx + 1}`).trim(),
        prompt: String(fq.prompt || fq.text || '').trim(),
        answer: String(fq.answer || '').trim(),
        notes: String(fq.notes || '').trim(),
      };
    });

    return { categories, finalQuestions };
  } catch (err) {
    throw new Error(`Game generation failed: ${err.message}`);
  }
}

export async function generateSingleCategory(
  apiKey,
  {
    categoryTitle = '',
    theme = 'General Pub Trivia',
    difficulty = 'Standard Pub',
    existingCategoryTitles = [],
    styleProfile = '',
    customInstructions = '',
    examples = [],
    avoidAnswers = [],
  } = {},
) {
  const styleBlock = buildStyleContextBlock({ styleProfile, customInstructions, examples, avoidAnswers });
  const isGenericTitle = !categoryTitle?.trim() || /^category\s*[1-6]$/i.test(categoryTitle.trim());

  const prompt = `You are an elite live pub-trivia writer authoring ONE complete category for "TNT Trivia".

CATEGORY BRIEF:
- ${isGenericTitle ? `Invent a fun, fresh category title fitting the theme "${theme}" (avoid overlapping with: ${existingCategoryTitles.filter(Boolean).join(', ') || 'none'}).` : `Category Title: "${categoryTitle.trim()}"`}
- Crowd Difficulty: ${difficulty}
- Write EXACTLY 7 questions in ascending difficulty: 10, 20, 30, 40, 50, 60, and "BOOST" (a fun 50-point bonus clue for this category).
- Every clue must be factually rock-solid, clear, and include brief private "notes" for the host.

${styleBlock}

Return ONLY valid JSON matching this exact schema:
{
  "title": "Category Title",
  "questions": [
    { "value": 10, "prompt": "...", "answer": "...", "notes": "..." },
    { "value": 20, "prompt": "...", "answer": "...", "notes": "..." },
    { "value": 30, "prompt": "...", "answer": "...", "notes": "..." },
    { "value": 40, "prompt": "...", "answer": "...", "notes": "..." },
    { "value": 50, "prompt": "...", "answer": "...", "notes": "..." },
    { "value": 60, "prompt": "...", "answer": "...", "notes": "..." },
    { "value": "BOOST", "prompt": "...", "answer": "...", "notes": "..." }
  ]
}`;

  try {
    const raw = await callGemini(apiKey, prompt, {
      temperature: 0.75,
      maxOutputTokens: 3000,
      jsonMode: true,
    });
    return normalizeGeneratedCategory(raw, isGenericTitle ? 'New Category' : categoryTitle.trim());
  } catch (err) {
    throw new Error(`Category generation failed: ${err.message}`);
  }
}

export async function rewriteSingleQuestion(
  apiKey,
  {
    categoryTitle = '',
    value = 30,
    currentPrompt = '',
    currentAnswer = '',
    currentNotes = '',
    instruction = 'Write a fresh trivia question for this category and point value.',
    styleProfile = '',
    customInstructions = '',
    examples = [],
    avoidAnswers = [],
  } = {},
) {
  const styleBlock = buildStyleContextBlock({ styleProfile, customInstructions, examples, avoidAnswers });

  const prompt = `You are an elite live pub-trivia writer.
Category: "${categoryTitle}"
Slot Value: ${value === 'BOOST' ? 'BOOST (50-pt bonus clue)' : `${value} points (out of 10-60 scale)`}
Current Prompt: "${currentPrompt || '(empty)'}"
Current Answer: "${currentAnswer || '(empty)'}"
Current Host Notes: "${currentNotes || '(none)'}"

HOST REQUEST: ${instruction}

${styleBlock}

Return ONLY valid JSON with these exact keys:
{
  "prompt": "The updated or brand-new trivia question",
  "answer": "Concise, unambiguous official answer",
  "notes": "Brief private host notes (acceptable alternates, pronunciation, or fun fact)"
}`;

  try {
    const raw = await callGemini(apiKey, prompt, {
      temperature: 0.7,
      maxOutputTokens: 800,
      jsonMode: true,
    });
    return {
      prompt: String(raw?.prompt || raw?.text || '').trim(),
      answer: String(raw?.answer || '').trim(),
      notes: String(raw?.notes || '').trim(),
    };
  } catch (err) {
    throw new Error(`Question rewrite failed: ${err.message}`);
  }
}

export async function factCheckTriviaQuestions(apiKey, questionsList) {
  if (!Array.isArray(questionsList) || questionsList.length === 0) {
    return [];
  }

  const payload = JSON.stringify(
    questionsList.map((q) => ({
      id: q.id,
      category: q.category,
      value: q.value,
      prompt: q.prompt,
      answer: q.answer,
    })),
  );

  const prompt = `You are a strict, meticulous trivia fact-checker auditing pub-trivia questions before a live event.
Check EVERY item in the JSON array for:
- Factual errors or wrong dates/names/numbers
- Ambiguous wording where multiple answers could be equally valid
- Outdated facts

Return ONLY a pure JSON array with one object per input item:
- "id": exact matching id from input
- "status": "ok" (factually solid and clear), "warning" (minor ambiguity or needs clarification), or "error" (factually wrong or broken)
- "issue": empty string if "ok", otherwise a concise 1-sentence explanation
- "suggestedPrompt": improved prompt if status is warning/error (or empty string if ok)
- "suggestedAnswer": corrected official answer if status is warning/error (or empty string if ok)

Questions to audit:
${payload}`;

  try {
    const parsed = await callGemini(apiKey, prompt, {
      temperature: 0.1,
      maxOutputTokens: 6000,
      jsonMode: true,
    });
    if (!Array.isArray(parsed)) {
      throw new Error('Fact-check did not return a JSON array.');
    }
    return parsed;
  } catch (err) {
    throw new Error(`Fact-check failed: ${err.message}`);
  }
}
