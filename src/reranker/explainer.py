import sys
import os
import re
import json
import requests

# Ensure project root is in path
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

class RecommendationExplainer:
    def __init__(self):
        self.api_key = self._load_api_key()
        print("Recommendation Explainer initialized with Dynamic Book-Specific Intelligence.")

    def _load_api_key(self):
        key = os.getenv("GEMINI_API_KEY")
        if key:
            return key.strip()
        env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.env"))
        if os.path.exists(env_path):
            with open(env_path, "r", encoding="utf-8") as f:
                for line in f:
                    if line.strip().startswith("GEMINI_API_KEY="):
                        return line.strip().split("=", 1)[1].strip().strip('"\'')
        return None








    def _extract_motifs(self, text):
        t = str(text).lower()
        motifs = set()

        rules = [
            ("academy", ["academy", "school", "university", "college", "student", "scholar", "education", "class", "campus", "hogwarts", "boarding"]),
            ("darkness", ["dark", "shadow", "gothic", "death", "deadly", "blood", "evil", "night", "noir", "grim", "horror", "curse", "demon", "vampire"]),
            ("secrets", ["secret", "mystery", "hidden", "conspiracy", "forbidden", "clue", "enigma", "uncover", "truth", "lies", "lie", "murder", "detective", "investigation", "crime", "suspense", "killer"]),
            ("magic", ["magic", "wizard", "spell", "arcane", "witch", "sorcerer", "enchant", "dragon", "myth", "powers", "realm", "kingdom", "sword", "prophecy", "magical", "fae", "elf", "potter"]),
            ("survival", ["survival", "danger", "game", "hunger", "arena", "escape", "hunt", "isolated", "deadly", "survive", "wilderness", "peril"]),
            ("rebellion", ["rebel", "rebellion", "revolution", "regime", "oppress", "tyrant", "dystop", "empire", "fight", "resistance", "freedom", "totalitarian", "surveillance"]),
            ("cosmic", ["space", "sci-fi", "galaxy", "future", "alien", "star", "planet", "odyssey", "robot", "cyber", "ai", "dune", "quantum", "interstellar", "universe"]),
            ("growth", ["mind", "habit", "success", "productivity", "psychology", "growth", "think", "money", "leader", "power", "rules", "wealth", "strategy", "behavior", "discipline", "investing", "business"]),
            ("romance", ["love", "romance", "heart", "relationship", "passion", "couple", "dating", "marriage", "pride", "desire", "beloved", "tender", "longing", "courtship"]),
            ("history", ["history", "historic", "biography", "war", "century", "civilization", "revolution", "memoir", "historical", "president", "king", "queen", "empire", "legacy", "biographical", "ancient"]),
            ("technology", ["technology", "computing", "software", "code", "machine learning", "neural", "hardware", "digital", "data", "internet", "tech", "algorithm", "computer"]),
            ("philosophy", ["philosophy", "existential", "life", "meaning", "wisdom", "soul", "morality", "truth", "deep", "humanity", "society", "justice", "meditation", "1984"]),
            ("whimsical", ["calvin and hobbes", "comic strip", "cartoon", "whimsical"])
        ]

        for motif, keywords in rules:
            if any(re.search(r'\b' + re.escape(kw) + r'\b', t) if len(kw) <= 4 else kw in t for kw in keywords):
                motifs.add(motif)

        return motifs

    def explain(self, query, book, index=0):
        """
        Generates a personalized, context-aware explanation for why
        this specific book was recommended for the user's query, dynamically
        synthesizing the book's individual thematic strengths, authorship,
        and reader reception.
        """
        title = book.get('title', 'Unknown Title')
        authors = book.get('authors', 'Unknown Author')
        genre = book.get('genres', 'Fiction')
        desc = book.get('description', '')
        rating = float(book.get('average_rating', 4.0)) if book.get('average_rating') is not None else 4.0

        q_motifs = self._extract_motifs(query)
        b_motifs = self._extract_motifs(f"{title} {genre} {desc}")

        title_lower = title.lower()
        is_comic = "calvin and hobbes" in title_lower or "comic strip" in title_lower

        # What does this book specifically bring to the table?
        shared = q_motifs.intersection(b_motifs)

        if is_comic:
            angle = "delivers an imaginative and playful perspective with heartwarming whimsy and gentle existential humor"
            highlight = "a beloved creative favorite among readers"
        elif "academy" in b_motifs or ("academy" in shared):
            angle = "explores the perils of forbidden lore and institutional rivalries within an immersive scholarly backdrop"
            highlight = f"praised by {genre.lower()} readers for intense pacing"
        elif "darkness" in b_motifs or ("darkness" in shared):
            angle = "delves into shadowy supernatural tensions and secretive forces, matching your craving for dark atmospheric suspense"
            highlight = "celebrated for its brooding ambiance and depth"
        elif "secrets" in b_motifs or ("secrets" in shared) or ("secrets" in q_motifs and genre == "Mystery & Crime Thriller"):
            angle = "unravels complex layers of deception, hidden motives, and psychological intrigue that keep readers guessing"
            highlight = "a masterful puzzle praised by mystery readers"
        elif "survival" in b_motifs or "rebellion" in b_motifs or ("survival" in shared or "rebellion" in shared):
            angle = "plunges straight into brutal survival dilemmas and fierce resistance against oppressive authority"
            highlight = "a gripping page-turner loved by readers"
        elif "cosmic" in b_motifs or ("cosmic" in shared) or ("cosmic" in q_motifs and genre == "Sci-Fi & Dystopian"):
            angle = "expands on speculative futurism and technological marvels, exploring the far reaches of human and cosmic horizons"
            highlight = "acclaimed for imaginative scope and compelling world-building"
        elif "growth" in b_motifs or ("growth" in shared) or genre == "Business & Self-Help":
            angle = "provides transformative cognitive frameworks and practical principles to re-engineer habits and decision-making"
            highlight = "widely recommended across reading circles"
        elif "romance" in b_motifs or ("romance" in shared) or genre == "Romance & Drama":
            angle = "captures poignant emotional vulnerability and the complex friction of heartfelt interpersonal bonds"
            highlight = "cherished for its memorable character chemistry"
        elif "history" in b_motifs or ("history" in shared) or genre == "History & Biography":
            angle = "brings defining historical eras alive through rigorous narrative detail, cultural depth, and intimate character portraits"
            highlight = "celebrated for historical authenticity and storytelling"
        elif "technology" in b_motifs or ("technology" in shared) or genre == "Technology & AI Science":
            angle = "illuminates computational frontiers, algorithmic breakthroughs, and the evolving relationship between mind and machine"
            highlight = "a highly influential technical read"
        elif "philosophy" in b_motifs or ("philosophy" in shared) or genre == "Classics & Philosophy":
            angle = "invites contemplative meditation on morality, human nature, and timeless questions of meaning"
            highlight = "an enduring classic with deep thematic resonance"
        elif "magic" in b_motifs or ("magic" in shared) or genre == "Fantasy & Magic":
            angle = "immerses readers in vivid mystical lore, ancient enchantments, and epic fantasy storytelling"
            highlight = "a standout high-fantasy journey"
        else:
            angle = f"stands out in {genre.lower()} for its rich narrative textures, compelling pacing, and distinct authorial voice"
            highlight = "a compelling favorite among readers"

        # Varied sentence structures so adjacent cards never repeat opening patterns
        templates = [
            f"Selected for your interest in '{query}': '{title}' by {authors} {angle} — {highlight}.",
            f"Connects to your search through {authors}'s distinct {genre.lower()} vision, where '{title}' {angle}.",
            f"A natural match for your query: '{title}' {angle}, earning distinction as {highlight}."
        ]

        return templates[index % len(templates)]

    def explain_genre(self, book, genre_name="All Genres", index=0):
        """
        Generates a rich, meaningful, book-specific rationale for why this title was
        curated on the Genres page, synthesizing its specific narrative motifs,
        authorship, Goodreads reader volume, and critical standing.
        """
        title = book.get('title', 'Unknown Title')
        authors = book.get('authors', 'Unknown Author')
        genres = book.get('genres', genre_name)
        rating = float(book.get('average_rating', 4.0)) if book.get('average_rating') is not None else 4.0
        ratings_count = int(book.get('ratings_count', 0)) if book.get('ratings_count') is not None else 0
        desc = book.get('description', '')

        # Resolve clean genre label
        is_all = not genre_name or genre_name.strip().lower() in ["all", "all genres", "all genre"]
        if is_all:
            primary_genre = genres.split(',')[0].strip() if genres else "World Literature"
            genre_label = primary_genre
        else:
            genre_label = genre_name.strip()

        combined_text = f"{title} {genre_label} {genres} {desc}"
        b_motifs = self._extract_motifs(combined_text)

        title_lower = title.lower()
        is_comic = "calvin and hobbes" in title_lower or "comic strip" in title_lower

        # Determine authentic thematic angle based on book's traits and genre context
        if is_comic:
            angle = "delivers an imaginative blend of laugh-out-loud childhood antics, comic brilliance, and tender existential humor"
        elif any(w in genre_label.lower() for w in ["mystery", "thriller", "crime"]):
            if "darkness" in b_motifs or "gothic" in b_motifs:
                angle = "delves into chilling gothic dread, shadowy clues, and the haunting psychological contours of an unsolved crime"
            else:
                angle = "unravels an intricate labyrinth of deceptive motives, relentless investigative intrigue, and edge-of-your-seat suspense"
        elif any(w in genre_label.lower() for w in ["fantasy", "magic"]):
            if "academy" in b_motifs:
                angle = "explores the wonders of magical scholarship, hidden chambers, and legendary rivalries within an unforgettable wizarding world"
            else:
                angle = "builds a spellbinding tapestry of ancient enchantments, vivid mythic lore, and epic high-stakes conflict"
        elif any(w in genre_label.lower() for w in ["sci-fi", "science fiction", "dystopian"]):
            if "rebellion" in b_motifs:
                angle = "chronicles fierce resistance against futuristic totalitarian rule, planetary intrigue, and high-concept technology"
            else:
                angle = "stretches speculative horizons with visionary world-building, high-concept technology, and planetary drama"
        elif any(w in genre_label.lower() for w in ["business", "self-help"]):
            angle = "delivers evidence-based behavioral strategies, powerful mental models, and actionable insights to transform habits and thinking"
        elif any(w in genre_label.lower() for w in ["technology", "ai"]):
            angle = "illuminates modern computational frontiers, algorithmic breakthroughs, and the evolving intersection of human thought and machine intelligence"
        elif any(w in genre_label.lower() for w in ["history", "biography"]):
            angle = "breathes vivid life into defining historical eras through rigorous storytelling, intimate character portraits, and profound cultural context"
        elif any(w in genre_label.lower() for w in ["romance"]):
            angle = "tenderly captures magnetic interpersonal chemistry, poignant emotional vulnerability, and the complex friction of enduring love"
        elif "secrets" in b_motifs:
            angle = "unravels an intricate labyrinth of deceptive motives, hidden truths, and edge-of-your-seat psychological suspense"
        elif "magic" in b_motifs:
            angle = "builds a spellbinding tapestry of ancient enchantments, vivid mythic lore, and epic high-stakes conflict"
        elif "cosmic" in b_motifs:
            angle = "stretches speculative horizons with visionary world-building, high-concept technology, and planetary drama"
        elif "survival" in b_motifs or "rebellion" in b_motifs:
            angle = "thrusts readers into a pulse-pounding struggle of sheer survival, defiant resistance, and moral grit against oppressive powers"
        elif "growth" in b_motifs:
            angle = "delivers evidence-based behavioral strategies, powerful mental models, and actionable insights to transform habits and thinking"
        elif "philosophy" in b_motifs or "darkness" in b_motifs:
            angle = "probes haunting existential questions, psychological depth, and the intricate moral tensions of human nature"
        else:
            angle = f"stands out in {genre_label.lower()} for its rich narrative textures, compelling pacing, and distinct authorial voice"

        # Formulate reader acclaim highlight
        if ratings_count >= 1_000_000:
            acclaim = f"backed by over {round(ratings_count / 1_000_000, 1)}M readers worldwide"
        elif ratings_count >= 100_000:
            acclaim = f"cherished across {round(ratings_count / 1_000):,}K+ reader reviews"
        elif ratings_count >= 10_000:
            acclaim = f"praised by {round(ratings_count / 1_000):,}K+ community readers"
        else:
            acclaim = "loved by readers across reading circles"

        # Author string formatting
        author_clean = authors.strip() if authors else ""
        has_author = author_clean and author_clean.lower() not in ["unknown author", "unknown", "none"]
        author_possessive = f"{author_clean}'" if author_clean.endswith(('s', 'S')) else f"{author_clean}'s"

        # Varied sentence structures so adjacent cards never repeat the same opening
        if is_all:
            templates = [
                f"Curated as a premier masterwork in {genre_label}: {author_possessive + ' ' if has_author else ''}'{title}' {angle} — {acclaim}.",
                f"A standout literary landmark: '{title}'{(' by ' + author_clean) if has_author else ''} {angle}. Widely celebrated by readers.",
                f"Selected for its remarkable storytelling: {author_clean if has_author else 'This work'} {angle}, making '{title}' a defining classic ({acclaim}).",
                f"Representing the finest storytelling in {genre_label}: '{title}' {angle}.",
                f"'{title}'{(' by ' + author_clean) if has_author else ''} {angle}. It remains a reader favorite across generations, {acclaim}."
            ]
        else:
            templates = [
                f"Curated for {genre_label}: {author_possessive + ' ' if has_author else ''}'{title}' {angle} — {acclaim}.",
                f"A standout selection in {genre_label}: '{title}'{(' by ' + author_clean) if has_author else ''} {angle}. Widely celebrated by readers.",
                f"Selected for its narrative brilliance: {author_clean if has_author else 'This work'} {angle}, making '{title}' an indispensable pillar of {genre_label} ({acclaim}).",
                f"Representing the finest in {genre_label}: '{title}' {angle}.",
                f"'{title}'{(' by ' + author_clean) if has_author else ''} {angle}. It remains a definitive benchmark in {genre_label}, {acclaim}."
            ]

        return templates[index % len(templates)]

    def _generate_with_gemini(self, query, books):
        if not self.api_key or not books:
            return None

        book_items = [
            {
                "index": idx,
                "title": b.get("title", ""),
                "authors": b.get("authors", "Unknown Author"),
                "genres": b.get("genres", ""),
                "synopsis": str(b.get("description") or "")[:400],
            }
            for idx, b in enumerate(books)
        ]

        prompt = (
            f"You are a warm, perceptive book friend at ShelfKnows.\n"
            f"The reader just searched: \"{query}\"\n\n"
            f"Books:\n{json.dumps(book_items, ensure_ascii=False)}\n\n"
            "For each book in order, write 2-3 short, natural, easy-English sentences directly addressing the reader ('you') "
            "to explain WHY you picked this specific book for what they are feeling or looking for right now.\n"
            "Rules:\n"
            "- Explicitly connect the reader's search/mood to the specific perspective, comfort, or insight inside this book.\n"
            "- Do NOT just summarize the book — explain the personal fit (why this helps or speaks to what they searched).\n"
            "- Vary how you start each book's explanation; never repeat robotic openers like 'A natural match for your query' or 'Connects to your search'.\n"
            "- Do NOT mention star ratings.\n"
            "Return ONLY a JSON array of strings, one string per book in the exact same order."
        )

        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.6,
            },
        }

        for model_name in ("gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-3.1-flash-lite"):
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={self.api_key}"
            try:
                resp = requests.post(url, json=payload, timeout=12)
                resp.raise_for_status()
                data = resp.json()
                raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
                reasons = json.loads(raw_text)
                if isinstance(reasons, list) and len(reasons) == len(books):
                    return [str(r).strip() for r in reasons]
            except Exception as e:
                print(f"Gemini ({model_name}) fallback triggered: {e}")
        return None


    def _call_gemini(self, prompt, temperature=0.65):
        """Shared helper to call Gemini REST API with model fallback."""
        if not self.api_key:
            return None
        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": temperature},
        }
        for model_name in ("gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-3.1-flash-lite"):
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={self.api_key}"
            try:
                resp = requests.post(url, json=payload, timeout=12)
                resp.raise_for_status()
                data = resp.json()
                text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
                if text:
                    return text
            except Exception as e:
                print(f"Gemini ({model_name}) fallback triggered: {e}")
        return None

    def ask_about_book(self, title, authors="", genres="", description="", query="", shelf_titles=None):
        """
        On-demand Gemini LLM answer for 'Ask AI: Should I Read This?'.
        """
        synopsis = str(description or "").strip()[:700]
        context_parts = []
        if query and str(query).strip():
            context_parts.append(f'The reader searched for: "{str(query).strip()}"')
        if shelf_titles:
            titles_str = ", ".join([str(t).strip() for t in shelf_titles[:5] if t])
            if titles_str:
                context_parts.append(f"Books already saved in their shelf: {titles_str}")
        reader_context = "\n".join(context_parts) if context_parts else "The reader is browsing for their next great read."

        prompt = (
            "You are Picky, a warm, honest, perceptive book friend at ShelfKnows.\n"
            f"{reader_context}\n\n"
            f"Book: '{title}' by {authors or 'Unknown Author'}\n"
            f"Genres: {genres or 'General'}\n"
            f"Synopsis: {synopsis or 'No synopsis provided.'}\n\n"
            "Explain in 2-3 short, natural, easy-English sentences why the reader should read this book.\n"
            "Rules:\n"
            "- Speak directly to 'you'.\n"
            "- Mention what kind of mood, mindset, or reader this book is genuinely best for, based on its content.\n"
            "- If the reader's search query or saved shelf is provided, connect it naturally.\n"
            "- Do NOT mention star ratings or use robotic template openers."
        )

        text = self._call_gemini(prompt, temperature=0.65)
        if text:
            return text, "gemini"

        # Clean fallback if API key is missing or Gemini is temporarily unavailable
        genre_hint = str(genres or "thoughtful").split(",")[0].strip().lower()
        fallback = (
            f"If you're in the mood for {genre_hint} storytelling, '{title}' by {authors or 'this author'} "
            "is worth picking up for its engaging perspective and memorable takeaways."
        )
        return fallback, "fallback"

    def chat_with_picky(self, message, history=None, candidate_books=None, author_context=None, catalog_stats=None, shelf_titles=None):
        """
        Grounded multi-turn RAG chat for Picky, ShelfKnows' AI Book Companion.
        Answers strictly using retrieved ShelfKnows catalog data.
        """
        history = history or []
        candidate_books = candidate_books or []
        author_context = author_context or []
        catalog_stats = catalog_stats or {}

        books_block_lines = []
        for idx, b in enumerate(candidate_books[:8], 1):
            pages_str = f"{b.get('pages')} pages" if b.get("pages") else "pages N/A"
            year_str = f"Published {b.get('published_year')}" if b.get("published_year") else ""
            syn = str(b.get("description") or "").strip()[:260]
            books_block_lines.append(
                f"{idx}. \"{b.get('title')}\" by {b.get('authors')} | Rating: {b.get('average_rating')} "
                f"({b.get('ratings_count') or 0} ratings) | {pages_str} {year_str} | Genres: {b.get('genres')} | Synopsis: {syn}"
            )
        books_block = "\n".join(books_block_lines) if books_block_lines else "No exact book matches found for this query."

        authors_block = ""
        if author_context:
            a_lines = [
                f"- {a.get('name')}: {a.get('bio') or 'Featured author in ShelfKnows.'}"
                for a in author_context[:3]
            ]
            authors_block = "\nShelfKnows Author Info:\n" + "\n".join(a_lines)

        shelf_block = ""
        if shelf_titles:
            clean_shelf = [str(t).strip() for t in shelf_titles[:8] if t]
            if clean_shelf:
                shelf_block = f"\nUser's Saved Shelf (opted-in for this chat): {', '.join(clean_shelf)}"

        history_lines = []
        for turn in history[-6:]:
            role = "Reader" if turn.get("role") == "user" else "Picky"
            content = str(turn.get("content") or "").strip()[:400]
            if content:
                history_lines.append(f"{role}: {content}")
        history_block = "\n".join(history_lines) if history_lines else "No prior messages."

        stats_line = (
            f"ShelfKnows Catalog Stats: {catalog_stats.get('total_books', 15000)}+ curated books "
            f"across {catalog_stats.get('total_authors', 9000)}+ authors."
        )

        prompt = (
            "You are Picky, ShelfKnows' warm, perceptive AI book companion.\n"
            "STRICT GROUNDING RULES:\n"
            "1. Answer ONLY using the ShelfKnows Catalog Context provided below. NEVER invent books, authors, ratings, or page counts outside this context.\n"
            "2. If the reader asks about a specific book or author that is NOT in the retrieved ShelfKnows Catalog Context, honestly say it isn't in the matches found on ShelfKnows right now, and recommend the closest available books from the context.\n"
            "3. Keep your response warm, conversational, and concise (2-5 sentences). Mention exact book titles and why they fit.\n"
            "4. If the reader opted in with their Saved Shelf, connect your recommendations naturally to their saved books.\n\n"
            f"{stats_line}\n"
            f"{shelf_block}\n"
            f"{authors_block}\n\n"
            f"Retrieved ShelfKnows Books:\n{books_block}\n\n"
            f"Recent Conversation:\n{history_block}\n\n"
            f"Reader: {message}\n"
            "Picky:"
        )

        text = self._call_gemini(prompt, temperature=0.55)
        if text:
            return text, "gemini"

        if candidate_books:
            top_names = [f'"{b.get("title")}" by {b.get("authors")}' for b in candidate_books[:3]]
            return (
                f"Based on ShelfKnows' catalog, here are the closest matches I found for you: {', '.join(top_names)}. "
                "Tap any of the book cards below to explore their full synopsis, ratings, and details!"
            ), "fallback"

        return (
            "I couldn't find an exact match for that in ShelfKnows' current catalog. "
            "Try asking about a mood, genre, page length (like 'under 250 pages'), or an author's name!"
        ), "fallback"

    def attach_explanations(self, query, books):
        """
        Attaches personalized explanation strings to a list of recommended books.
        """
        for idx, book in enumerate(books):
            book['ai_explanation'] = self.explain(query, book, index=idx)
        return books

    def attach_genre_explanations(self, books, genre_name="All Genres"):
        """
        Attaches dynamic, personalized explanations to a list of curated genre books.
        """
        for idx, book in enumerate(books):
            book['ai_explanation'] = self.explain_genre(book, genre_name=genre_name, index=idx)
        return books

if __name__ == "__main__":
    explainer = RecommendationExplainer()

    sample_query = "books about rebellion against oppressive regimes"
    sample_book = {
        "title": "Seeds of Rebellion",
        "authors": "Brandon Mull",
        "genres": "Fantasy & Magic",
        "average_rating": 4.25
    }

    reason = explainer.explain(sample_query, sample_book)
    print("\nSample Recommendation Explanation:")
    print(reason)
