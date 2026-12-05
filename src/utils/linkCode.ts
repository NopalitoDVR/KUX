/**
 * Generates unique KUX Circle Link Codes in the format KUX-XXXX-YY
 * where XXXX is a 4-digit code and YY are 2 uppercase letters derived from the user's name.
 */

function extractTwoLetters(fullName: string): string {
  const cleaned = fullName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .trim()
    .toUpperCase();

  if (!cleaned) return 'KX';

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`;
  }
  const single = parts[0];
  if (single.length >= 2) {
    // Use first + next consonant if available (e.g. DIEGO -> DG), else first two letters
    const restConsonant = single.slice(1).match(/[BCDFGHJKLMNPQRSTVWXYZ]/);
    if (restConsonant && restConsonant[0]) {
      return `${single[0]}${restConsonant[0]}`;
    }
    return single.slice(0, 2);
  }
  return `${single[0]}X`;
}

export function normalizeLinkCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function generateLinkCode(
  fullName: string,
  existingCodes?: Iterable<string>
): string {
  const used = new Set<string>();
  if (existingCodes) {
    for (const c of existingCodes) {
      if (c) used.add(normalizeLinkCode(c));
    }
  }
  const suffix = extractTwoLetters(fullName);

  for (let attempt = 0; attempt < 60; attempt++) {
    const num = Math.floor(1000 + Math.random() * 9000);
    const candidate = `KUX-${num}-${suffix}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }

  const fallback = String(Date.now()).slice(-4);
  return `KUX-${fallback}-${suffix}`;
}

export function generateDeterministicLinkCode(seed: string, fullName: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = 1000 + (Math.abs(hash) % 9000);
  const suffix = extractTwoLetters(fullName);
  return `KUX-${num}-${suffix}`;
}
