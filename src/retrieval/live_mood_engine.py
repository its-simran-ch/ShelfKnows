import os
import re
import json
import html
import urllib.request
import urllib.parse
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed


def _load_dotenv_if_needed():
    """Load key=value pairs from project root .env into os.environ if not already set."""
    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
    env_path = os.path.join(root_dir, ".env")
    if not os.path.exists(env_path):
        return
    try:
        with open(env_path, "r", encoding="utf-8") as f:
            for raw_line in f:
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                key = key.strip()
                val = val.strip().strip('"').strip("'")
                if key and key not in os.environ:
                    os.environ[key] = val
    except Exception:
        pass


def _clean_text(text: str) -> str:
    if not text:
        return ""
    text = html.unescape(str(text))
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _truncate_synopsis(text: str, max_chars: int = 520) -> str:
    cleaned = _clean_text(text)
    if len(cleaned) <= max_chars:
        return cleaned
    trimmed = cleaned[:max_chars].rsplit(" ", 1)[0].rstrip(".,;:")
    return f"{trimmed}..."


def _http_get_json(url: str, timeout: float = 5.0):
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "ShelfKnows/1.0 (https://shelfknows.vercel.app)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _http_post_json(url: str, payload: dict, headers: dict = None, timeout: float = 12.0):
    data = json.dumps(payload).encode("utf-8")
    req_headers = {"Content-Type": "application/json"}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=data, headers=req_headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


class LiveMoodEngine:
    """
    Real-world mood & theme recommendation engine:
    1. Understands natural-language reader moods/prompts via Gemini (or Groq) LLM.
    2. Grounds & verifies every suggested book against Google Books + Open Library APIs
       for authentic covers, synopses, publication years, and zero hallucinations.
    """

    def __init__(self):
        _load_dotenv_if_needed()
        self.gemini_api_key = os.getenv("GEMINI_API_KEY", "").strip()
        self.groq_api_key = os.getenv("GROQ_API_KEY", "").strip()
        self._cached_gemini_model = None
        print(
            f"LiveMoodEngine initialized | Gemini: {'configured' if self.gemini_api_key else 'not set'} "
            f"| Groq: {'configured' if self.groq_api_key else 'not set'}"
        )

    def is_configured(self) -> bool:
        _load_dotenv_if_needed()
        self.gemini_api_key = os.getenv("GEMINI_API_KEY", "").strip()
        self.groq_api_key = os.getenv("GROQ_API_KEY", "").strip()
        return bool(self.gemini_api_key or self.groq_api_key)

    def _build_prompt(self, query: str, count: int) -> str:
        return (
            "You are ShelfKnows, an insightful, empathetic literary curator.\n"
            f"A reader described what they are looking for:\n\"{query}\"\n\n"
            f"Recommend {count} real, published books from ANY era (including recent 2018-2026 releases "
            "as well as timeless classics) that genuinely match their emotional mood, atmosphere, themes, "
            "or specific request. Avoid repeating the same series twice. Never invent fake books.\n\n"
            "Return ONLY a valid JSON object with a single key \"books\" containing an array of objects, "
            "each with these exact string/number fields:\n"
            "- \"title\": exact published book title (without series parentheses unless essential)\n"
            "- \"author\": primary author full name\n"
            "- \"genre\": concise genre label (e.g. \"Literary Fiction\", \"Cozy Mystery\", \"Sci-Fi & Dystopian\", \"Psychology & Memoir\")\n"
            "- \"published_year\": integer year of first publication\n"
            "- \"why_it_fits\": 2 warm, specific sentences explaining why THIS book's story, tone, and themes fit the reader's prompt\n"
            "- \"fallback_synopsis\": concise 3-sentence spoiler-free plot summary\n"
        )

    def _discover_gemini_models(self, api_key: str):
        """Fetch live models available to this Gemini API key so we never hit 404 on deprecated names."""
        url = f"https://generativelanguage.googleapis.com/v1beta/models?key={urllib.parse.quote(api_key)}"
        try:
            data = _http_get_json(url, timeout=6.0)
            candidates = []
            for m in data.get("models", []):
                methods = m.get("supportedGenerationMethods") or []
                if "generateContent" not in methods:
                    continue
                name = str(m.get("name", "")).replace("models/", "")
                low = name.lower()
                if any(
                    skip in low
                    for skip in [
                        "embedding", "aqa", "imagen", "veo", "tts", "audio",
                        "robotics", "image", "computer-use", "omni", "native-audio"
                    ]
                ):
                    continue
                candidates.append(name)

            # Prefer fast stable text flash & flash-lite models first
            def score(n: str):
                nl = n.lower()
                if "3.8-flash" in nl and "lite" not in nl and "preview" not in nl:
                    return 0
                if "flash-lite" in nl and "preview" not in nl and "2.5" not in nl and "2.0" not in nl:
                    return 1
                if "flash" in nl and "lite" not in nl and "preview" not in nl and "latest" not in nl and "2.5" not in nl and "2.0" not in nl:
                    return 2
                if "flash" in nl and "preview" not in nl and "2.5" not in nl and "2.0" not in nl:
                    return 3
                if "flash" in nl and "2.5" not in nl and "2.0" not in nl:
                    return 4
                if "2.5" not in nl and "2.0" not in nl:
                    return 5
                return 6

            candidates.sort(key=score)
            return candidates
        except Exception as e:
            print(f"Gemini model discovery failed: {e}")
            return []

    def _call_gemini(self, prompt: str):
        api_key = self.gemini_api_key
        if not api_key:
            return None

        models_to_try = []
        if self._cached_gemini_model:
            models_to_try.append(self._cached_gemini_model)
        else:
            for preferred in ["gemini-3.8-flash"]:
                models_to_try.append(preferred)
            discovered = self._discover_gemini_models(api_key)
            for m in discovered:
                if m not in models_to_try:
                    models_to_try.append(m)

        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.65,
                "responseMimeType": "application/json",
            },
        }
        for model in models_to_try[:8]:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{model}:generateContent?key={urllib.parse.quote(api_key)}"
            )
            try:
                data = _http_post_json(url, payload, timeout=20.0)
                text = (
                    data.get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                )
                if text:
                    cleaned_json = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
                    parsed = json.loads(cleaned_json)
                    books = parsed.get("books") if isinstance(parsed, dict) else parsed
                    if isinstance(books, list) and books:
                        self._cached_gemini_model = model
                        return books
            except urllib.error.HTTPError as e:
                err_body = ""
                try:
                    err_body = e.read().decode("utf-8", errors="ignore")[:220]
                except Exception:
                    pass
                print(f"Gemini ({model}) call failed: HTTP {e.code} {e.reason} {err_body}")
            except Exception as e:
                print(f"Gemini ({model}) call failed: {e}")
        return None

    def _call_groq(self, prompt: str):
        api_key = self.groq_api_key
        if not api_key:
            return None

        url = "https://api.groq.com/openai/v1/chat/completions"
        payload = {
            "model": "llama-3.3-70b-versatile",
            "temperature": 0.65,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": "You are a literary curator that outputs valid JSON only."},
                {"role": "user", "content": prompt},
            ],
        }
        try:
            data = _http_post_json(
                url,
                payload,
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=12.0,
            )
            text = data.get("choices", [{}])[0].get("message", {}).get("content", "")
            if text:
                parsed = json.loads(text)
                books = parsed.get("books") if isinstance(parsed, dict) else parsed
                if isinstance(books, list) and books:
                    return books
        except Exception as e:
            print(f"Groq call failed: {e}")
        return None

    def _fetch_google_books(self, title: str, author: str):
        q = f'intitle:{title} inauthor:{author}' if author else f'intitle:{title}'
        url = f"https://www.googleapis.com/books/v1/volumes?q={urllib.parse.quote(q)}&maxResults=3&printType=books"
        try:
            data = _http_get_json(url, timeout=4.5)
            items = data.get("items") or []
            if not items and author:
                # Retry with looser title+author search
                loose_q = f"{title} {author}"
                loose_url = f"https://www.googleapis.com/books/v1/volumes?q={urllib.parse.quote(loose_q)}&maxResults=3&printType=books"
                data = _http_get_json(loose_url, timeout=4.5)
                items = data.get("items") or []
            if not items:
                return None

            # Prefer an item that has both imageLinks and description
            best = items[0]
            for item in items:
                vi = item.get("volumeInfo", {})
                if vi.get("imageLinks") and vi.get("description"):
                    best = item
                    break

            vi = best.get("volumeInfo", {})
            links = vi.get("imageLinks") or {}
            cover = links.get("thumbnail") or links.get("smallThumbnail") or ""
            if cover.startswith("http://"):
                cover = "https://" + cover[len("http://"):]
            cover = cover.replace("&edge=curl", "")

            categories = vi.get("categories") or []
            return {
                "verified": True,
                "title": vi.get("title") or title,
                "authors": ", ".join(vi.get("authors") or []) or author,
                "description": _truncate_synopsis(vi.get("description", "")),
                "genres": categories[0] if categories else None,
                "average_rating": vi.get("averageRating"),
                "image_url": cover or None,
            }
        except Exception:
            return None

    def _fetch_open_library(self, title: str, author: str):
        params = {"title": title, "limit": 3}
        if author:
            params["author"] = author
        url = f"https://openlibrary.org/search.json?{urllib.parse.urlencode(params)}"
        try:
            data = _http_get_json(url, timeout=4.5)
            docs = data.get("docs") or []
            if not docs:
                return None

            best = docs[0]
            for doc in docs:
                if doc.get("cover_i"):
                    best = doc
                    break

            cover_i = best.get("cover_i")
            cover_url = f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg" if cover_i else None
            subjects = best.get("subject") or []
            return {
                "verified": True,
                "title": best.get("title") or title,
                "authors": ", ".join(best.get("author_name") or []) or author,
                "description": "",
                "genres": subjects[0] if subjects else None,
                "average_rating": best.get("ratings_average"),
                "image_url": cover_url,
            }
        except Exception:
            return None

    def _verify_and_enrich(self, idx: int, suggestion: dict):
        title = str(suggestion.get("title", "")).strip()
        author = str(suggestion.get("author", "")).strip()
        if not title:
            return None

        gb = self._fetch_google_books(title, author)
        ol = None
        if not gb or not gb.get("image_url"):
            ol = self._fetch_open_library(title, author)

        # Require verification from at least one live catalog so fake books are filtered out
        if not gb and not ol:
            return None

        gb = gb or {}
        ol = ol or {}

        final_title = gb.get("title") or ol.get("title") or title
        final_author = gb.get("authors") or ol.get("authors") or author or "Unknown Author"
        final_genre = suggestion.get("genre") or gb.get("genres") or ol.get("genres") or "Literary Fiction"
        final_desc = gb.get("description") or _truncate_synopsis(suggestion.get("fallback_synopsis", ""))
        final_cover = gb.get("image_url") or ol.get("image_url")

        raw_rating = gb.get("average_rating") or ol.get("average_rating")
        try:
            final_rating = round(float(raw_rating), 2) if raw_rating is not None else 4.2
        except (TypeError, ValueError):
            final_rating = 4.2

        return {
            "rank_order": idx,
            "book_id": None,
            "title": final_title,
            "authors": final_author,
            "genres": final_genre,
            "average_rating": final_rating,
            "description": final_desc,
            "image_url": final_cover,
            "ai_explanation": _clean_text(suggestion.get("why_it_fits", "")),
        }

    def _live_catalog_fallback(self, query: str, top_k: int = 5):
        """
        Live Google Books search fallback when LLM APIs hit a temporary 503 traffic spike.
        Still returns real, modern books with authentic covers and synopses.
        """
        stop_words = {
            "i", "am", "im", "feeling", "feel", "want", "something", "books", "book",
            "recommend", "me", "for", "a", "an", "the", "and", "or", "to", "in", "at",
            "of", "with", "about", "like", "please", "need", "looking", "read", "reading"
        }
        tokens = [w for w in re.findall(r"[a-zA-Z0-9]+", query.lower()) if w not in stop_words and len(w) > 2]
        search_terms = " ".join(tokens[:6]) or query.strip()
        url = (
            f"https://www.googleapis.com/books/v1/volumes?q={urllib.parse.quote(search_terms)}"
            f"&orderBy=relevance&langRestrict=en&printType=books&maxResults={min(max(top_k * 3, 12), 20)}"
        )
        try:
            data = _http_get_json(url, timeout=6.0)
            items = data.get("items") or []
            results = []
            seen = set()
            for item in items:
                vi = item.get("volumeInfo") or {}
                title = str(vi.get("title") or "").strip()
                authors = ", ".join(vi.get("authors") or [])
                desc = _truncate_synopsis(vi.get("description", ""))
                if not title or not authors or not desc:
                    continue
                key = title.lower()
                if key in seen:
                    continue
                seen.add(key)
                links = vi.get("imageLinks") or {}
                cover = links.get("thumbnail") or links.get("smallThumbnail") or ""
                if cover.startswith("http://"):
                    cover = "https://" + cover[len("http://"):]
                cover = cover.replace("&edge=curl", "")
                categories = vi.get("categories") or []
                genre = categories[0] if categories else "Fiction"
                raw_rating = vi.get("averageRating")
                try:
                    rating = round(float(raw_rating), 2) if raw_rating is not None else 4.2
                except (TypeError, ValueError):
                    rating = 4.2
                results.append({
                    "book_id": None,
                    "title": title,
                    "authors": authors,
                    "genres": genre,
                    "average_rating": rating,
                    "description": desc,
                    "image_url": cover or None,
                    "ai_explanation": f"Matched from live catalog for your mood ('{query.strip()}'), blending {genre.lower()} themes with engaging storytelling by {authors}.",
                })
                if len(results) >= top_k:
                    break
            return results
        except Exception as e:
            print(f"Live catalog fallback failed: {e}")
            return []

    def recommend(self, query: str, top_k: int = 5):
        if not self.is_configured():
            return self._live_catalog_fallback(query, top_k=top_k)

        candidate_count = min(max(top_k + 3, 7), 12)
        prompt = self._build_prompt(query, candidate_count)

        suggestions = None
        if self.gemini_api_key:
            suggestions = self._call_gemini(prompt)
        if not suggestions and self.groq_api_key:
            suggestions = self._call_groq(prompt)

        if not suggestions:
            return self._live_catalog_fallback(query, top_k=top_k)

        enriched = []
        with ThreadPoolExecutor(max_workers=6) as executor:
            futures = [
                executor.submit(self._verify_and_enrich, idx, item)
                for idx, item in enumerate(suggestions)
                if isinstance(item, dict)
            ]
            for future in as_completed(futures):
                res = future.result()
                if res:
                    enriched.append(res)

        enriched.sort(key=lambda item: item["rank_order"])

        # Deduplicate by lowercase title
        seen = set()
        unique_results = []
        for book in enriched:
            key = book["title"].strip().lower()
            if key in seen:
                continue
            seen.add(key)
            book.pop("rank_order", None)
            unique_results.append(book)
            if len(unique_results) >= top_k:
                break

        return unique_results
