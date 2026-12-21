<div align="center">

  <img src="https://raw.githubusercontent.com/its-simran-ch/ShelfKnows/main/frontend/public/logo-transparent.png?v=2" alt="ShelfKnows Logo" width="180" />

  ### *Tell it what's on your mind, and it'll help you find your next book.*

  [![Live Website](https://img.shields.io/badge/Live%20Website-shelf--knows.vercel.app-164E63?style=for-the-badge&logo=vercel&logoColor=white)](https://shelf-knows.vercel.app)
  [![Hugging Face Spaces](https://img.shields.io/badge/Backend%20API-Hugging%20Face%20Spaces-FFD21E?style=for-the-badge&logo=huggingface&logoColor=black)](https://huggingface.co/spaces/Simran09/shelfknows-api)
  [![React 18](https://img.shields.io/badge/Frontend-React%2018%20%7C%20Vite-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
  [![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
  [![Supabase](https://img.shields.io/badge/Auth%20%26%20Sync-Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)

  <br />

  <p align="center">
    An AI-powered book recommendation platform and reader space built around moods, life phases, and everyday thoughts — powered by hybrid semantic + BM25 retrieval, neural cross-encoder reranking, and <b>15,475+ curated books</b>.
  </p>

  <p align="center">
    <a href="https://shelf-knows.vercel.app"><b>Try ShelfKnows ➔</b></a>
  </p>

</div>

---

## Why I Built ShelfKnows

As readers, our desire to pick up a book usually comes from where we are in life — a mood, an unanswered question, or a specific phase we're going through.

Whenever things feel a bit stuck or aren't working out, I find myself looking for books on habits, focus, and getting back on track. When I'm curious to learn something new — like tech or machine learning — I look for books that teach me something useful. And on days when I feel low, tired, or just want to relax with a cup of chai, I simply want a good story to get lost in — whether that's a warm, comforting read or a thrilling mystery.

The funny thing is, in all these moments, we rarely know an exact book title or author. We just know what we're going through, how we want to feel, or what we need help with.

That's why I built **ShelfKnows**.

I wanted a place where you don't have to worry about picking the right search keywords. You can just type whatever is on your mind in your own everyday words — like:
- *"feeling burnt out and need a warm, hopeful read"*
- *"a quiet, emotional story for a rainy night"*
- *"looking for clarity, purpose, and quiet wisdom"*

And beyond finding books, I also wanted it to feel like a cozy corner where you can save your favorite reads to your personal shelf, talk about books with other readers in **The Community**, and share your reading reflections in **The Reading Room**.

---

## What You Can Do on ShelfKnows

### 1. Search by Mood, Feeling, or Storyline
- Describe what you feel like reading in plain, everyday English (and pick Top 3, 5, 8, or 10 recommendations).
- Tap **"Discover More Like This"** on any book card or book detail page to find similar reads.
- **Books Your Shelf Thinks You'll Love**: Get personalized recommendations generated from the books you've saved to your shelf.

### 2. Explore Full Book Pages
- Clicking any book title opens its full page with the cover, rating, page count, publication year, genre tags, an expandable synopsis (automatically enriched from Open Library & Wikipedia if a book's description is missing or short), 5-star user rating, **About the Author**, and a direct Amazon link.

### 3. Browse Authors (Global & Indian Literature)
- Explore **190+ featured author profiles** with portraits, book counts, total ratings, average ratings, top genres, and bios — including both global bestsellers and Indian authors.
- Click any author card to see all of their books available in ShelfKnows.

### 4. The Reader's Desk (Your Profile, Synced Across Devices)
- Sign in with Email/Password or Google (via **Supabase Auth**) and keep your reading life synced across laptop and mobile:
  - **Your Shelf**: Organize books into *All Books*, *Want to Read*, *Currently Reading*, and *Already Read*.
  - **Your Shared Articles**: Keep track of the reading articles you've shared in The Reading Room.
  - **Your Favorite Lines & Quotes**: Save the quotes that stayed with you.
  - **Edit Profile**: Update your name, reader headline (like *"Your Fellow Reader"*), photo, or password anytime.

### 5. The Community & The Reading Room
- **The Community**: Recommend books you loved, add *"A Few Words on This Read"* and a favorite quote, and join conversations through reader comments (*Thoughts*).
- **The Reading Room**: Share and read personal reading articles from **Substack**, **Medium**, and **LinkedIn** with automatic link previews (title, cover image, excerpt, and author).

### 6. Works Smoothly on Both Laptop & Mobile
- Designed cleanly for both desktop and mobile screens — with consistent page spacing, compact book cards, and an easy-to-navigate profile layout.

---

## How the Recommendation Engine Works

Under the hood, ShelfKnows uses a **two-stage hybrid retrieval and neural cross-encoder reranking pipeline** (`src/api/main.py`) tuned for mood and story relevance:

```
                              [ User Query ]
             "feeling burnt out and need a warm, hopeful read"
                                    │
                  ┌─────────────────┴─────────────────┐
                  ▼                                   ▼
     [ Smart Title / Author ]              [ Stage 1: Hybrid Retrieval ]
        Direct Fast-Path               ┌──────────────┴──────────────┐
     (Exact titles, authors,           ▼                             ▼
      or "books like <title>")   Dense Vector Search           Sparse BM25
                                 all-MiniLM-L6-v2           Lexical Keywords
                                 + ChromaDB (384-dim)      Title, Author, Tags
                                       └──────────────┬──────────────┘
                                                      ▼
                                       Reciprocal Rank Fusion (RRF, k=60)
                                                      │
                                                      ▼
                                       [ Stage 2: Neural Cross-Encoder ]
                                       cross-encoder/ms-marco-MiniLM-L-6-v2
                                         (Deep query-book pair scoring)
                                                      │
                                                      ▼
                                        [ Top-K Recommended Books ]
                                     + Live Synopsis Enrichment (when needed)
```

1. **Smart Title & Author Fast-Path (`_smart_title_or_author_search`):** Detects exact book titles, author searches, or *"books like ..."* queries and returns direct catalog matches immediately.
2. **Stage 1 — Hybrid Retrieval (`src/retrieval/hybrid_engine.py`):**
   - **Dense Vector Search (`src/retrieval/vector_search.py`):** Embeds the user's query using `all-MiniLM-L6-v2` (384-dimensional vectors) and searches **ChromaDB** to capture mood, emotion, and conceptual similarity even when exact keywords don't match.
   - **Sparse BM25 Search (`src/retrieval/bm25_search.py`):** Matches exact book titles, author names, and specific keywords with fast lexical scoring.
   - **Reciprocal Rank Fusion (`RRF`, `k = 60`):** Merges Dense Vector + BM25 rankings using weighted RRF. *(Note: Simulated collaborative filtering is intentionally disabled with `include_cf=False` in production mood search so recommendations stay strictly grounded in thematic and emotional relevance.)*
3. **Stage 2 — Neural Cross-Encoder Reranking (`src/reranker/reranker.py`):** Evaluates `(query, book_description)` pairs jointly using `cross-encoder/ms-marco-MiniLM-L-6-v2` across the top candidate pool before returning the final Top-K books.
4. **Live Synopsis Enrichment (`src/utils/synopsis_enricher.py`):** Automatically enriches short or missing descriptions from Open Library and Wikipedia so readers always get meaningful book context.

---

## Dataset & Catalog

The final production catalog in `data/books_cleaned.csv` contains **15,475 curated books** across **7,513 unique authors**, built step by step through the following pipeline:

1. **Combining Two Goodreads Datasets (`notebook/08_rich_dataset_eda_and_upgrade.ipynb`):**
   - Merged **Goodreads Best Books Ever** and **Goodbooks-10k Extended** into one unified catalog so ShelfKnows covers both popular classics/bestsellers and deeper thematic reads across genres.
2. **Schema Alignment, Cleaning & Deduplication:**
   - Standardized differing column names across both datasets into a single clean schema (`title`, `authors`, `published_year`, `pages`, `genres`, `average_rating`, `ratings_count`, `image_url`, `description`).
   - Removed duplicate entries by normalized `title + authors`, and filtered strictly for books with real plot synopses (`>= 50` characters), multi-genre tags, verified cover image URLs, and real page counts (`pages`).
3. **Recent Releases Sync (`src/utils/sync_recent_books.py`):**
   - Added popular recent books via **Open Library** and **Wikipedia** so newer releases are also discoverable alongside timeless classics.
4. **Indian Literature & Authors Expansion (`src/utils/merge_indian_books.py`, `src/utils/sync_indian_books_ol.py`):**
   - Expanded the catalog with Indian authors and India-focused books sourced from Goodreads and Open Library so Indian literature is well represented across search and the Authors directory.
5. **NLP Feature Engineering (`combined_text`):**
   - Combined each book's key signals into one structured text field (`Title | Author | Published | Genre | Summary`) so both semantic embeddings and BM25 keyword search capture the full context of every book.
6. **Enriched Author Profiles (`data/authors_meta.json`, `src/utils/fetch_authors_meta.py`):**
   - Curated **190 author profiles** with portraits and concise biographies fetched from the **Wikipedia REST API** and **Open Library**, ranked on the Authors page using a unified relevance score across global and Indian authors.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite, Vanilla CSS (custom design tokens & responsive media queries) |
| **Backend API** | Python 3.10+, FastAPI, Uvicorn, Pydantic |
| **AI / ML & Search** | `sentence-transformers` (`all-MiniLM-L6-v2`, `cross-encoder/ms-marco-MiniLM-L-6-v2`), `rank-bm25`, ChromaDB, Pandas, NumPy, Scikit-learn |
| **Auth & Cloud Sync** | Supabase (PostgreSQL `profiles`, `user_saved_books`, `reading_room_articles`, plus Supabase Auth & cross-device `user_metadata` sync) |
| **Deployment** | Vercel (Frontend + `/api/*` edge rewrite proxy) & Hugging Face Spaces (Dockerized FastAPI backend) |

---

## API Endpoints

The FastAPI backend (`src/api/main.py`, served via `app.py`) exposes the following endpoints:

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/` | Service health & welcome message |
| `GET` | `/health` | Engine readiness & index health status |
| `POST` | `/api/recommend` | Hybrid retrieval + cross-encoder reranked book recommendations for a query |
| `POST` | `/api/recommend-for-shelf` | Personalized recommendations tailored to books on the user's shelf |
| `GET` | `/api/authors/popular` | Ranked popular authors with portraits, bios, ratings, and top genres |
| `GET` | `/api/authors/books` | All catalog books for a selected author |
| `GET` | `/api/genres/books` | Curated books filtered by genre |
| `GET` | `/api/articles/preview` | Fetches Open Graph / meta preview for Substack, Medium, or LinkedIn URLs |

---

## Project Structure

```
ShelfKnows/
├── app.py                          # Hugging Face Spaces / Uvicorn entry point
├── Dockerfile                      # Container config for FastAPI backend
├── requirements.txt                # Production Python dependencies
├── vercel.json                     # Vercel SPA & /api/* reverse proxy config
├── data/
│   ├── books_cleaned.csv           # 15,475 cleaned & enriched books
│   └── authors_meta.json           # 190 enriched author bios & photo URLs
├── src/
│   ├── api/main.py                 # FastAPI routes & startup model loading
│   ├── retrieval/
│   │   ├── vector_search.py        # ChromaDB + all-MiniLM-L6-v2 semantic search
│   │   ├── bm25_search.py          # BM25 lexical keyword search
│   │   ├── collaborative_filtering.py
│   │   └── hybrid_engine.py        # Weighted Reciprocal Rank Fusion (RRF)
│   ├── reranker/
│   │   ├── reranker.py             # Cross-encoder ms-marco-MiniLM-L-6-v2
│   │   └── explainer.py            # Grounded recommendation insights
│   └── utils/                      # Data cleaning, Open Library/Wiki sync, enrichment
├── notebook/                       # 01–08 EDA, retrieval, reranking & evaluation notebooks
└── frontend/
    ├── src/
    │   ├── App.jsx                 # Main React app, pages, auth & cloud sync
    │   ├── index.css               # Design system & desktop/mobile responsive styles
    │   ├── lib/supabase.js         # Supabase client initialization
    │   └── data/articles.js        # Editorial Reading Room articles
    └── package.json
```

---

## Running Locally

### 1. Clone the Repository
```bash
git clone https://github.com/its-simran-ch/ShelfKnows.git
cd ShelfKnows
```

### 2. Backend Setup (FastAPI + AI Models)
```bash
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt

# Start the FastAPI server
uvicorn app:app --host 0.0.0.0 --port 8000 --reload
```
Interactive Swagger docs will be available at `http://localhost:8000/docs`.

### 3. Frontend Setup (React + Vite)
Create `frontend/.env` using `frontend/.env.example` as a reference:
```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```
Then install dependencies and start the dev server:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## Built By

**Simran Chaudhary** — reader, developer, and creator of ShelfKnows.

- **LinkedIn:** [linkedin.com/in/simranchaudhary07](https://www.linkedin.com/in/simranchaudhary07/)
- **Substack:** [substack.com/@simranch07](https://substack.com/@simranch07)
- **Try ShelfKnows:** [shelf-knows.vercel.app](https://shelf-knows.vercel.app)

---

<div align="center">
  <sub>Built with curiosity, multiple cups of chai with coconut biscuit, and a love for reading.</sub>
</div>
