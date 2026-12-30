export interface ParsedTinkercad {
  isValid: boolean;
  embedUrl: string | null;
  openUrl: string | null;
  reason?: string;
}

const ALLOWED_HOSTS = new Set(["tinkercad.com", "www.tinkercad.com"]);

export function parseTinkercadUrl(raw: string): ParsedTinkercad {
  const trimmed = raw.trim();
  if (!trimmed) return { isValid: false, embedUrl: null, openUrl: null };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { isValid: false, embedUrl: null, openUrl: null, reason: "Invalid URL" };
  }
  if (!["https:", "http:"].includes(url.protocol)) {
    return { isValid: false, embedUrl: null, openUrl: null, reason: "Unsupported protocol" };
  }
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
    return { isValid: false, embedUrl: null, openUrl: null, reason: "Only tinkercad.com URLs allowed" };
  }
  const match = url.pathname.match(/^\/things\/([a-zA-Z0-9_-]+)/);
  if (!match) {
    return { isValid: true, embedUrl: null, openUrl: url.toString() };
  }
  return {
    isValid: true,
    embedUrl: `https://www.tinkercad.com/embed/${match[1]}`,
    openUrl: `https://www.tinkercad.com/things/${match[1]}`,
  };
}
