/**
 * Detects whether lyrics input is one of the built-in sample verses
 * (including lightly modified variants where a user clicked 1–2 rhyme chips)
 * so sample tryouts do not count toward Today's Missions or WorkGuard.
 */
export function isSampleLyricsText(text, sampleTexts = []) {
  const normalized = String(text || '').trim();
  if (!normalized || !Array.isArray(sampleTexts) || sampleTexts.length === 0) {
    return false;
  }

  const trimmedSamples = sampleTexts
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  if (trimmedSamples.some((sample) => normalized === sample)) {
    return true;
  }

  const sampleLineSet = new Set();
  for (const sample of trimmedSamples) {
    for (const line of sample.split(/\r?\n/)) {
      const cleaned = line.trim();
      if (cleaned) sampleLineSet.add(cleaned);
    }
  }

  const lines = normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0 || sampleLineSet.size === 0) {
    return false;
  }

  let matchedCount = 0;
  for (const line of lines) {
    if (sampleLineSet.has(line)) matchedCount += 1;
  }

  return matchedCount / lines.length >= 0.5;
}
