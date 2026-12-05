// Tavily web search + page fetch (free tier). Set TAVILY_API_KEY.
// Failures return empty results; the Research Agent then reports thin evidence
// instead of inventing anything.

export type SearchResult = { title: string; url: string; content: string };

export const hasSearch = () => !!process.env.TAVILY_API_KEY;

export async function search(query: string, maxResults = 5): Promise<SearchResult[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return [];
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: key, query, max_results: maxResults, include_answer: false }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map((r: any) => ({
      title: r.title || "",
      url: r.url || "",
      content: (r.content || "").slice(0, 600),
    }));
  } catch {
    return [];
  }
}

// Read one page in more depth (used when a search result looks like a strong lead).
export async function fetchPage(url: string): Promise<SearchResult | null> {
  const key = process.env.TAVILY_API_KEY;
  if (!key || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetch("https://api.tavily.com/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: key, urls: [url] }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const r = (data.results || [])[0];
    if (!r) return null;
    const text = String(r.raw_content || r.content || "").replace(/\s+/g, " ").trim();
    if (!text) return null;
    return { title: r.title || url, url: r.url || url, content: text.slice(0, 1800) };
  } catch {
    return null;
  }
}
