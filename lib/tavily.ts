// Tavily web search (free tier). Set TAVILY_API_KEY.
// Without a key, research falls back to the user's typed notes only.

export type SearchResult = { title: string; url: string; content: string };

export async function search(
  query: string,
  maxResults = 5
): Promise<SearchResult[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return [];
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        query,
        max_results: maxResults,
        include_answer: false,
      }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map((r: any) => ({
      title: r.title || "",
      url: r.url || "",
      content: (r.content || "").slice(0, 500),
    }));
  } catch {
    return [];
  }
}
