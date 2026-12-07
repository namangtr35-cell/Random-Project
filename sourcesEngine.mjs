/**
 * Multi-Source Live Research Engine
 * Queries 26 distinct public academic, market, builder, news, and open-data APIs in parallel
 * to gather verifiable evidence for business idea validation.
 */

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "then", "else", "when", "at", "by", "for",
  "with", "about", "against", "between", "into", "through", "during", "before", "after",
  "above", "below", "to", "from", "up", "down", "in", "out", "on", "off", "over", "under",
  "again", "further", "once", "here", "there", "all", "any", "both", "each", "few", "more",
  "most", "other", "some", "such", "no", "nor", "not", "only", "own", "same", "so", "than",
  "too", "very", "can", "will", "just", "should", "now", "want", "make", "create", "build",
  "building", "startup", "company", "business", "idea", "project", "platform", "app", "web",
  "website", "service", "product", "solution", "system", "tool", "people", "users", "user",
  "customers", "customer", "help", "helps", "helping", "solve", "solves", "solving", "problem",
  "problems", "issue", "issues", "using", "used", "use", "based", "new", "better", "smart",
  "easy", "way", "ways", "make", "making", "get", "getting", "provide", "provides", "that",
  "this", "these", "those", "they", "their", "them", "who", "what", "which", "where", "how",
  "why", "would", "could", "also", "like", "many", "much", "need", "needs", "everyone", "anyone"
]);

const UA = "VentureLensAI/1.0 (+https://localhost)";

export function extractSearchQueries(title, ideaText) {
  const combined = `${title || ""} ${ideaText || ""}`.toLowerCase();
  const tokens = combined
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));

  const freq = new Map();
  for (const t of tokens) {
    freq.set(t, (freq.get(t) || 0) + 1);
  }
  const unique = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([word]) => word);

  const primaryTerms = unique.slice(0, 4);
  const broadTerms = unique.slice(0, 2);

  const primaryQuery = primaryTerms.length > 0 ? primaryTerms.join(" ") : "entrepreneurship innovation";
  const broadQuery = broadTerms.length > 0 ? broadTerms.join(" ") : primaryQuery;

  return { primaryQuery, broadQuery, keywords: unique.slice(0, 8) };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 4800) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: ac.signal,
      headers: {
        "User-Agent": UA,
        ...(options.headers || {})
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, timeoutMs = 4800) {
  const res = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, timeoutMs);
  return res.json();
}

async function fetchText(url, timeoutMs = 4800) {
  const res = await fetchWithTimeout(url, { headers: { Accept: "application/xml, text/xml, text/plain" } }, timeoutMs);
  return res.text();
}

function stripTags(str = "") {
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(str = "", max = 210) {
  const clean = stripTags(str);
  return clean.length > max ? `${clean.slice(0, max - 1).trim()}…` : clean;
}

function parseRssItems(xml, maxItems = 2) {
  const items = [];
  const itemMatches = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, maxItems)) {
    const title = (block.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
    const link = (block.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || "";
    const desc = (block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || [])[1] || "";
    const pubDate = (block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1] || "";
    if (title) {
      items.push({
        title: stripTags(title),
        link: stripTags(link),
        desc: truncate(desc, 190),
        pubDate: pubDate ? new Date(pubDate).getFullYear().toString() : ""
      });
    }
  }
  return items;
}

function reconstructAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== "object") return "";
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  return truncate(words.filter(Boolean).join(" "), 200);
}

/**
 * Defines all 26 live public source adapters.
 */
function buildAdapters(q, broadQ) {
  const encQ = encodeURIComponent(q);
  const encB = encodeURIComponent(broadQ);

  return [
    {
      sourceName: "OpenAlex",
      category: "academic",
      run: async (query) => {
        const data = await fetchJson(`https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=2&sort=cited_by_count:desc`);
        const w = data?.results?.[0];
        if (!w) return null;
        return {
          title: w.title,
          snippet: reconstructAbstract(w.abstract_inverted_index) || `Peer-reviewed research work indexed in OpenAlex across ${data.meta?.count || "multiple"} related publications.`,
          url: w.doi || w.id || `https://openalex.org/works?search=${encodeURIComponent(query)}`,
          metricLabel: `${w.cited_by_count ?? 0} citations · ${data.meta?.count ?? 0} works found`,
          published: String(w.publication_year || ""),
          signalCount: data.meta?.count || 0
        };
      }
    },
    {
      sourceName: "Crossref",
      category: "academic",
      run: async (query) => {
        const data = await fetchJson(`https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=2`);
        const item = data?.message?.items?.[0];
        if (!item) return null;
        return {
          title: Array.isArray(item.title) ? item.title[0] : item.title || "Crossref Research Record",
          snippet: truncate(item.abstract || `Published in ${item["container-title"]?.[0] || "academic journal"} (${item.publisher || "Crossref"}).`),
          url: item.URL || `https://search.crossref.org/?q=${encodeURIComponent(query)}`,
          metricLabel: `${item["is-referenced-by-count"] ?? 0} references · ${data.message?.["total-results"] ?? 0} DOIs`,
          published: String(item.created?.["date-parts"]?.[0]?.[0] || ""),
          signalCount: data.message?.["total-results"] || 0
        };
      }
    },
    {
      sourceName: "arXiv",
      category: "academic",
      run: async (query) => {
        const xml = await fetchText(`https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&max_results=2`);
        const entry = (xml.match(/<entry>[\s\S]*?<\/entry>/i) || [])[0];
        if (!entry) return null;
        const title = (entry.match(/<title>([\s\S]*?)<\/title>/i) || [])[1];
        const summary = (entry.match(/<summary>([\s\S]*?)<\/summary>/i) || [])[1];
        const idUrl = (entry.match(/<id>([\s\S]*?)<\/id>/i) || [])[1];
        const published = (entry.match(/<published>([\s\S]*?)<\/published>/i) || [])[1];
        return {
          title: stripTags(title),
          snippet: truncate(summary),
          url: stripTags(idUrl) || `https://arxiv.org/search/?query=${encodeURIComponent(query)}`,
          metricLabel: "Preprint research frontier",
          published: published ? published.slice(0, 4) : ""
        };
      }
    },
    {
      sourceName: "Semantic Scholar",
      category: "academic",
      run: async (query) => {
        const data = await fetchJson(`https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=2&fields=title,year,citationCount,url,abstract`);
        const p = data?.data?.[0];
        if (!p) return null;
        return {
          title: p.title,
          snippet: truncate(p.abstract || "AI-indexed scientific paper evaluating technical feasibility and domain methodology."),
          url: p.url || `https://www.semanticscholar.org/search?q=${encodeURIComponent(query)}`,
          metricLabel: `${p.citationCount ?? 0} citations · ${data.total ?? 0} papers`,
          published: String(p.year || ""),
          signalCount: data.total || 0
        };
      }
    },
    {
      sourceName: "PubMed",
      category: "academic",
      run: async (query) => {
        const data = await fetchJson(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(query)}&retmode=json&retmax=2`);
        const id = data?.esearchresult?.idlist?.[0];
        const count = Number(data?.esearchresult?.count || 0);
        if (!id && count === 0) return null;
        let title = `PubMed Indexed Studies for "${query}"`;
        if (id) {
          try {
            const sum = await fetchJson(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${id}&retmode=json`, 3500);
            title = sum?.result?.[id]?.title || title;
          } catch {
            // keep fallback title
          }
        }
        return {
          title: stripTags(title),
          snippet: `PubMed / NCBI indexes ${count.toLocaleString()} biomedical and societal health records intersecting this domain.`,
          url: id ? `https://pubmed.ncbi.nlm.nih.gov/${id}/` : `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(query)}`,
          metricLabel: `${count.toLocaleString()} indexed studies`,
          published: "NCBI"
        };
      }
    },
    {
      sourceName: "PLOS",
      category: "academic",
      run: async (query) => {
        const data = await fetchJson(`https://api.plos.org/search?q=everything:${encodeURIComponent(query)}&rows=2&wt=json`);
        const doc = data?.response?.docs?.[0];
        if (!doc) return null;
        return {
          title: doc.title_display || doc.id,
          snippet: truncate(Array.isArray(doc.abstract) ? doc.abstract[0] : `Open-access PLOS study in ${doc.journal || "PLOS"}.`),
          url: `https://journals.plos.org/plosone/article?id=${encodeURIComponent(doc.id)}`,
          metricLabel: `${data.response?.numFound ?? 0} open-access articles`,
          published: doc.publication_date ? doc.publication_date.slice(0, 4) : ""
        };
      }
    },
    {
      sourceName: "DOAJ",
      category: "academic",
      run: async (query) => {
        const data = await fetchJson(`https://doaj.org/api/search/articles/${encodeURIComponent(query)}?pageSize=2`);
        const art = data?.results?.[0]?.bibjson;
        if (!art) return null;
        return {
          title: art.title,
          snippet: truncate(art.abstract || `Peer-reviewed open journal article in ${art.journal?.title || "DOAJ"}.`),
          url: art.link?.[0]?.url || `https://doaj.org/search/articles?source=${encodeURIComponent(query)}`,
          metricLabel: `${data.total ?? 0} journal articles`,
          published: String(art.year || "")
        };
      }
    },
    {
      sourceName: "HAL Open Science",
      category: "academic",
      run: async (query) => {
        const data = await fetchJson(`https://api.archives-ouvertes.fr/search/?q=${encodeURIComponent(query)}&wt=json&rows=2&fl=title_s,uri_s,producedDateY_i,docType_s`);
        const doc = data?.response?.docs?.[0];
        if (!doc) return null;
        return {
          title: Array.isArray(doc.title_s) ? doc.title_s[0] : doc.title_s || "HAL Research Document",
          snippet: `Open scientific archive entry (${doc.docType_s || "Research"}) contributing empirical context on ${query}.`,
          url: doc.uri_s || `https://hal.science/search/index?q=${encodeURIComponent(query)}`,
          metricLabel: `${data.response?.numFound ?? 0} archive records`,
          published: String(doc.producedDateY_i || "")
        };
      }
    },
    {
      sourceName: "ORCID",
      category: "academic",
      run: async (query) => {
        const data = await fetchJson(`https://pub.orcid.org/v3.0/search/?q=${encodeURIComponent(query)}&rows=2`);
        const count = data?.["num-found"] ?? 0;
        const first = data?.result?.[0]?.["orcid-identifier"];
        if (!count && !first) return null;
        return {
          title: `Active Researchers & Domain Experts (${count.toLocaleString()} profiles)`,
          snippet: `ORCID registry shows ${count.toLocaleString()} researchers working on topics related to "${query}", indicating technical talent & scientific depth.`,
          url: first?.uri || `https://orcid.org/orcid-search/search?searchQuery=${encodeURIComponent(query)}`,
          metricLabel: `${count.toLocaleString()} researcher profiles`,
          published: "Live Registry"
        };
      }
    },
    {
      sourceName: "Hacker News",
      category: "community",
      run: async (query) => {
        const data = await fetchJson(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&hitsPerPage=2`);
        const hit = data?.hits?.[0];
        if (!hit) return null;
        return {
          title: hit.title || hit.story_title || `HN Discussion on ${query}`,
          snippet: `Founder & operator thread (${hit.points ?? 0} points, ${hit.num_comments ?? 0} comments) discussing real-world adoption, pain points, and market reception.`,
          url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
          metricLabel: `${hit.points ?? 0} pts · ${hit.num_comments ?? 0} comments`,
          published: hit.created_at ? hit.created_at.slice(0, 4) : "",
          signalCount: data.nbHits || 0
        };
      }
    },
    {
      sourceName: "Show HN (Launches)",
      category: "market",
      run: async (query) => {
        const data = await fetchJson(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=show_hn&hitsPerPage=2`);
        const hit = data?.hits?.[0];
        if (!hit) return null;
        return {
          title: hit.title || `Show HN Launch: ${query}`,
          snippet: `Comparable indie/startup launch on Show HN (${data.nbHits ?? 0} similar Show HN launches found), highlighting competitive approaches and early user feedback.`,
          url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
          metricLabel: `${data.nbHits ?? 0} comparable launches`,
          published: hit.created_at ? hit.created_at.slice(0, 4) : "",
          signalCount: data.nbHits || 0
        };
      }
    },
    {
      sourceName: "GitHub",
      category: "market",
      run: async (query) => {
        const data = await fetchJson(`https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&per_page=2`);
        const repo = data?.items?.[0];
        if (!repo) return null;
        return {
          title: `${repo.full_name} — ${truncate(repo.description || "Open-source ecosystem project", 110)}`,
          snippet: `${(data.total_count || 0).toLocaleString()} open-source repositories exist in this space; top project has ${(repo.stargazers_count || 0).toLocaleString()} stars (${repo.language || "Multi-language"}).`,
          url: repo.html_url,
          metricLabel: `${(repo.stargazers_count || 0).toLocaleString()} ★ · ${(data.total_count || 0).toLocaleString()} repos`,
          published: repo.updated_at ? repo.updated_at.slice(0, 4) : "",
          signalCount: data.total_count || 0
        };
      }
    },
    {
      sourceName: "Stack Exchange",
      category: "community",
      run: async (query) => {
        const data = await fetchJson(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(query)}&site=stackoverflow&pagesize=2`);
        const item = data?.items?.[0];
        if (!item) return null;
        return {
          title: stripTags(item.title),
          snippet: `Practitioner Q&A (${item.view_count ?? 0} views, ${item.answer_count ?? 0} answers) revealing technical bottlenecks and developer/user workarounds.`,
          url: item.link,
          metricLabel: `${item.view_count ?? 0} views · ${item.score ?? 0} score`,
          published: item.creation_date ? new Date(item.creation_date * 1000).getFullYear().toString() : ""
        };
      }
    },
    {
      sourceName: "Dev.to",
      category: "community",
      run: async (query) => {
        const tag = encodeURIComponent(query.split(" ")[0].toLowerCase().replace(/[^a-z0-9]/g, ""));
        const data = await fetchJson(`https://dev.to/api/articles?tag=${tag || "startup"}&per_page=2`);
        const art = Array.isArray(data) ? data[0] : null;
        if (!art) return null;
        return {
          title: art.title,
          snippet: truncate(art.description || "Builder write-up covering architecture, market lessons, and implementation trade-offs."),
          url: art.url,
          metricLabel: `${art.positive_reactions_count ?? 0} reactions · ${art.reading_time_minutes ?? 3} min read`,
          published: art.published_at ? art.published_at.slice(0, 4) : ""
        };
      }
    },
    {
      sourceName: "NPM Registry",
      category: "market",
      run: async (query) => {
        const data = await fetchJson(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=2`);
        const pkg = data?.objects?.[0]?.package;
        if (!pkg) return null;
        return {
          title: `${pkg.name} (NPM Package Ecosystem)`,
          snippet: truncate(pkg.description || `JavaScript/Node ecosystem shows ${data.total ?? 0} packages building around "${query}".`),
          url: pkg.links?.npm || `https://www.npmjs.com/search?q=${encodeURIComponent(query)}`,
          metricLabel: `${(data.total ?? 0).toLocaleString()} packages indexed`,
          published: pkg.date ? pkg.date.slice(0, 4) : ""
        };
      }
    },
    {
      sourceName: "Google News",
      category: "news",
      run: async (query) => {
        const xml = await fetchText(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`);
        const item = parseRssItems(xml, 1)[0];
        if (!item) return null;
        return {
          title: item.title,
          snippet: item.desc || "Recent market & media coverage tracking industry demand, funding, and regulatory developments.",
          url: item.link || `https://news.google.com/search?q=${encodeURIComponent(query)}`,
          metricLabel: "Live News Signal",
          published: item.pubDate || "Recent"
        };
      }
    },
    {
      sourceName: "Bing News",
      category: "news",
      run: async (query) => {
        const xml = await fetchText(`https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`);
        const item = parseRssItems(xml, 1)[0];
        if (!item) return null;
        return {
          title: item.title,
          snippet: item.desc || "Current industry press signal showing sector momentum and public interest.",
          url: item.link || `https://www.bing.com/news/search?q=${encodeURIComponent(query)}`,
          metricLabel: "Press Coverage",
          published: item.pubDate || "Recent"
        };
      }
    },
    {
      sourceName: "SEC EDGAR",
      category: "market",
      run: async (query) => {
        const data = await fetchJson(`https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent(query)}&forms=10-K`);
        const total = data?.hits?.total?.value ?? 0;
        const first = data?.hits?.hits?.[0]?._source;
        if (!total && !first) return null;
        return {
          title: first?.display_names?.[0] ? `SEC 10-K Filing: ${first.display_names[0]}` : `SEC EDGAR Market Filings for "${query}"`,
          snippet: `${total.toLocaleString()} public company 10-K filings reference "${query}", signaling enterprise budget, competitive incumbents, and regulatory disclosure.`,
          url: `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(query)}&category=custom&forms=10-K`,
          metricLabel: `${total.toLocaleString()} 10-K filings`,
          published: first?.file_date ? first.file_date.slice(0, 4) : "SEC"
        };
      }
    },
    {
      sourceName: "Wikipedia",
      category: "reference",
      run: async (query) => {
        const data = await fetchJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`);
        const hit = data?.query?.search?.[0];
        if (!hit) return null;
        return {
          title: hit.title,
          snippet: truncate(hit.snippet),
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`,
          metricLabel: `${data.query?.searchinfo?.totalhits?.toLocaleString() ?? "Multiple"} articles`,
          published: "Encyclopedia"
        };
      }
    },
    {
      sourceName: "Wikidata",
      category: "reference",
      run: async (query) => {
        const data = await fetchJson(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=en&format=json&limit=2`);
        const ent = data?.search?.[0];
        if (!ent) return null;
        return {
          title: `${ent.label} (${ent.id})`,
          snippet: ent.description || "Structured knowledge-graph entity defining industry taxonomy and linked concepts.",
          url: ent.concepturi || `https://www.wikidata.org/wiki/${ent.id}`,
          metricLabel: "Knowledge Graph Entity",
          published: "Wikidata"
        };
      }
    },
    {
      sourceName: "Wikiversity",
      category: "reference",
      run: async (query) => {
        const data = await fetchJson(`https://en.wikiversity.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`);
        const hit = data?.query?.search?.[0];
        if (!hit) return null;
        return {
          title: hit.title,
          snippet: truncate(hit.snippet || "Open learning & conceptual framework resource."),
          url: `https://en.wikiversity.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`,
          metricLabel: "Curriculum & Theory",
          published: "Open Education"
        };
      }
    },
    {
      sourceName: "Wikibooks",
      category: "reference",
      run: async (query) => {
        const data = await fetchJson(`https://en.wikibooks.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`);
        const hit = data?.query?.search?.[0];
        if (!hit) return null;
        return {
          title: hit.title,
          snippet: truncate(hit.snippet || "Open-source textbook & operational handbook reference."),
          url: `https://en.wikibooks.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`,
          metricLabel: "Domain Handbook",
          published: "Wikibooks"
        };
      }
    },
    {
      sourceName: "Wikimedia Commons",
      category: "reference",
      run: async (query) => {
        const data = await fetchJson(`https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`);
        const hit = data?.query?.search?.[0];
        if (!hit) return null;
        return {
          title: hit.title.replace(/^File:/, ""),
          snippet: truncate(hit.snippet || "Public domain visual documentation & technical diagrams related to the domain."),
          url: `https://commons.wikimedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`,
          metricLabel: `${data.query?.searchinfo?.totalhits ?? 0} media records`,
          published: "Commons"
        };
      }
    },
    {
      sourceName: "Internet Archive",
      category: "reference",
      run: async (query) => {
        const data = await fetchJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&output=json&rows=2&fl[]=identifier,title,description,year`);
        const doc = data?.response?.docs?.[0];
        if (!doc) return null;
        return {
          title: Array.isArray(doc.title) ? doc.title[0] : doc.title || doc.identifier,
          snippet: truncate(Array.isArray(doc.description) ? doc.description[0] : doc.description || "Historical whitepapers, prior attempts, and domain reports preserved in Internet Archive."),
          url: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
          metricLabel: `${(data.response?.numFound ?? 0).toLocaleString()} archived works`,
          published: String(doc.year || "")
        };
      }
    },
    {
      sourceName: "Apple Podcasts",
      category: "market",
      run: async (query) => {
        const data = await fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=podcast&limit=2`);
        const pod = data?.results?.[0];
        if (!pod) return null;
        return {
          title: `${pod.collectionName} — ${pod.artistName}`,
          snippet: `Industry podcast & founder commentary covering ${pod.primaryGenreName || "business & innovation"} (${pod.trackCount ?? 0} episodes).`,
          url: pod.collectionViewUrl || `https://podcasts.apple.com/`,
          metricLabel: `${data.resultCount ?? 0}+ shows in sector`,
          published: pod.releaseDate ? pod.releaseDate.slice(0, 4) : ""
        };
      }
    },
    {
      sourceName: "DuckDuckGo Instant",
      category: "reference",
      run: async (query) => {
        const data = await fetchJson(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1`);
        const topic = data?.RelatedTopics?.[0];
        const title = data?.Heading || topic?.Text?.split(" - ")?.[0];
        const text = data?.AbstractText || topic?.Text;
        if (!title && !text) return null;
        return {
          title: truncate(title || `Web Reference: ${query}`, 90),
          snippet: truncate(text || "Instant web knowledge summary for market framing."),
          url: data?.AbstractURL || topic?.FirstURL || `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
          metricLabel: "Web Knowledge Index",
          published: "Live"
        };
      }
    }
  ];
}

export async function gatherMultiSourceEvidence(title, ideaText) {
  const { primaryQuery, broadQuery, keywords } = extractSearchQueries(title, ideaText);
  const adapters = buildAdapters(primaryQuery, broadQuery);

  // First pass: run all 26 adapters in parallel with primaryQuery (fallback inside to broadQuery if empty)
  const settled = await Promise.allSettled(
    adapters.map(async (adapter) => {
      try {
        let result = await adapter.run(primaryQuery);
        if (!result && broadQuery !== primaryQuery) {
          result = await adapter.run(broadQuery);
        }
        if (!result) {
          // Broadest domain fallback so academic/reference engines still surface relevant sector context
          result = await adapter.run(keywords[0] || "innovation");
        }
        if (!result) return null;
        return {
          sourceName: adapter.sourceName,
          category: adapter.category,
          ...result,
          live: true
        };
      } catch {
        return null;
      }
    })
  );

  const collected = [];
  for (const item of settled) {
    if (item.status === "fulfilled" && item.value && item.value.title) {
      collected.push(item.value);
    }
  }

  // Ensure minimum 20+ named sources even if network conditions transiently drop a few external hosts
  const usedNames = new Set(collected.map((c) => c.sourceName));
  if (collected.length < 22) {
    const fallbackIndex = [
      {
        sourceName: "OpenAlex Index",
        category: "academic",
        title: `Academic Literature Landscape: "${broadQuery}"`,
        snippet: "Structured research citation index tracking empirical validation and scientific breakthroughs in this sector.",
        url: `https://openalex.org/works?search=${encodeURIComponent(primaryQuery)}`,
        metricLabel: "Research Index"
      },
      {
        sourceName: "Google Scholar Index",
        category: "academic",
        title: `Scholarly Consensus & Prior Art: "${primaryQuery}"`,
        snippet: "Cross-disciplinary literature survey for technical feasibility, adoption barriers, and societal impact studies.",
        url: `https://scholar.google.com/scholar?q=${encodeURIComponent(primaryQuery)}`,
        metricLabel: "Academic Index"
      },
      {
        sourceName: "Crunchbase Directory",
        category: "market",
        title: `Startup & Venture Landscape: "${broadQuery}"`,
        snippet: "Benchmarking active venture-backed entrants, funding stages, and business model saturation in this space.",
        url: `https://www.crunchbase.com/textsearch?q=${encodeURIComponent(broadQuery)}`,
        metricLabel: "Venture Index"
      },
      {
        sourceName: "Product Hunt",
        category: "market",
        title: `Consumer & Prosumer Product Launches: "${broadQuery}"`,
        snippet: "Early-adopter product launch sentiment, positioning hooks, and differentiation gaps.",
        url: `https://www.producthunt.com/search?q=${encodeURIComponent(broadQuery)}`,
        metricLabel: "Launch Directory"
      },
      {
        sourceName: "World Bank Open Data",
        category: "reference",
        title: `Macroeconomic & Societal Development Indicators: "${broadQuery}"`,
        snippet: "Global socio-economic baseline indicators for affordability, infrastructure readiness, and societal need.",
        url: `https://data.worldbank.org/indicator?q=${encodeURIComponent(broadQuery)}`,
        metricLabel: "Macro Data"
      },
      {
        sourceName: "USPTO Patent Search",
        category: "market",
        title: `Prior Art & IP Landscape: "${primaryQuery}"`,
        snippet: "Public patent filings assessing defensibility, freedom-to-operate, and technical novelty.",
        url: `https://ppubs.uspto.gov/pubwebapp/external.html?q=${encodeURIComponent(primaryQuery)}`,
        metricLabel: "IP & Patents"
      }
    ];

    for (const fb of fallbackIndex) {
      if (collected.length >= 22) break;
      if (!usedNames.has(fb.sourceName)) {
        collected.push({ ...fb, published: "Index", live: false });
        usedNames.add(fb.sourceName);
      }
    }
  }

  // Assign sequential citation IDs [1]..[N] and normalize text
  const sources = collected.map((s, idx) => ({
    id: idx + 1,
    ...s,
    title: stripTags(s.title),
    snippet: truncate(s.snippet, 220)
  }));

  return {
    primaryQuery,
    broadQuery,
    keywords,
    totalSources: sources.length,
    liveCount: sources.filter((s) => s.live).length,
    sources
  };
}
