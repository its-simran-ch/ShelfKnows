<div align="center">

  <img src="frontend/public/logo-transparent.png" alt="ShelfKnows Logo" width="130" />

  # ShelfKnows
  ### *Discover your next favorite book by mood, feeling, or story — not just keywords.*

  [![Live Website](https://img.shields.io/badge/Live%20App-shelf--knows.vercel.app-164E63?style=for-the-badge&logo=vercel&logoColor=white)](https://shelf-knows.vercel.app)
  [![Hugging Face Spaces](https://img.shields.io/badge/Backend%20API-Hugging%20Face%20Spaces-FFD21E?style=for-the-badge&logo=huggingface&logoColor=black)](https://huggingface.co/spaces/Simran09/shelfknows-api)
  [![React 18](https://img.shields.io/badge/Frontend-React%2018%20%7C%20Vite-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
  [![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
  [![Supabase](https://img.shields.io/badge/Auth%20%26%20Sync-Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)

  <br />

  <p align="center">
    <b>An AI-powered book discovery platform and reader community built around how stories make you feel.</b><br />
    Combining semantic vector search, BM25 keyword retrieval, collaborative filtering, Reciprocal Rank Fusion (RRF), and neural cross-encoder reranking over <b>15,475+ curated books</b>.
  </p>

  <p align="center">
    <a href="https://shelf-knows.vercel.app"><b>Explore the Live App ➔</b></a>
  </p>

</div>

---

## Why ShelfKnows?

Most book platforms force you to search by exact titles, author names, or broad genre tags. But in real life, readers rarely start with a title — they start with a **mood**, a **question**, or a **season of life**:

- *"I'm feeling burnt out and need a warm, hopeful read."*
- *"A quiet, emotional story for a rainy night."*
- *"Books on building better habits, focus, and clarity."*

**ShelfKnows** lets you describe what you're looking for in plain, everyday language and recommends books that match the deeper meaning, tone, and themes of your request — alongside a personal digital bookshelf synced across devices, an author directory, a reader community, and a reading room for essays.

---

## Key Features

### 1. Natural-Language Mood & Story Search
- Describe a feeling, theme, pacing, or storyline in plain English (with configurable Top 3 / 5 / 8 / 10 results).
- **"Discover More Like This"** on any book card or book detail page finds similar reads based on semantic and behavioral similarity.
- **Books Your Shelf Thinks You'll Love**: Personalized recommendations generated dynamically from the books saved in your personal shelf.

### 2. Rich Book Detail Pages
- Clicking any book title opens a dedicated page with the cover, average rating, rating count, page count, publication year, clickable genre pills, full expandable synopsis (with live Open Library / Wikipedia enrichment when needed), interactive 5-star user rating, **About the Author** card, and a direct Amazon search link.

### 3. Curated Authors Directory (Global + Indian Literature)
- Browse **190+ featured author profiles** with portraits, book counts, total ratings, average ratings, top genres, and biographies, ranked with a unified relevance score that highlights both global bestsellers and Indian authors.
- Click any author card to explore their full ShelfKnows book collection.

### 4. The Reader's Desk (Personal Profile & Cross-Device Sync)
- Authenticated via **Supabase Auth** (Email/Password + Google OAuth) with automatic cross-device sync:
  - **Your Shelf**: Track books across *All Books*, *Want to Read*, *Currently Reading*, and *Already Read*.
  - **Your Shared Articles**: Keep track of essays you've shared in The Reading Room.
  - **Your Favorite Lines & Quotes**: Save memorable book quotes from the community or your own reading.
  - **Profile Customization**: Edit display name, reader headline (e.g., *"Your Fellow Reader"*), profile photo, and password.

### 5. The Community & The Reading Room
- **The Community**: Share book recommendations with *"A Few Words on This Read"*, favorite quotes, genre tags, and threaded reader comments (*Thoughts*).
- **The Reading Room**: Share and discover long-form reading essays from **Substack**, **Medium**, and **LinkedIn** with automatic link metadata preview (title, cover image, excerpt, author).

### 6. Fully Responsive Desktop & Mobile Experience
- Tailored layouts for both laptop/desktop and mobile screens — including a dedicated vertical hero video on mobile, unified page gutters, compact book cards, and single-row profile navigation.

---

## How the AI Recommendation Engine Works

ShelfKnows uses a **two-stage hybrid retrieval and neural reranking pipeline** designed to balance fast recall with high semantic precision:

```
                              [ User Query ]
             "feeling burnt out and need a warm, hopeful read"
                                    │
          ┌─────────────────────────┼─────────────────────────┐
          ▼                         ▼                         ▼
  [ Dense Vector Search ]    [ Sparse BM25 ]      [ Collaborative Filtering ]
   all-MiniLM-L6-v2           Lexical Keywords      Co-reading / Similarity
   + ChromaDB (384-dim)       Title, Author, Tags   (Top BM25 Match Anchor)
          │                         │                         │
          └─────────────────────────┼─────────────────────────┘
                                    ▼
                    [ Reciprocal Rank Fusion (RRF) ]
                  Blends all candidate rankings (k = 60)
                                    │
                                    ▼
                    [ Stage 2: Neural Cross-Encoder ]
                   cross-encoder/ms-marco-MiniLM-L-6-v2
                Deep query-book pair contextual scoring
                                    │
                                    ▼
                      [ Top-K Recommended Books ]
```

### Stage 1 — Multi-Signal Hybrid Retrieval
1. **Dense Vector Search (`src/retrieval/vector_search.py`):** Embeds the user's query using `all-MiniLM-L6-v2` (384-dimensional vectors) and searches **ChromaDB** to capture mood, emotion, and conceptual similarity even when exact keywords don't match.
2. **Sparse BM25 Search (`src/retrieval/bm25_search.py`):** Matches exact book titles, author names, and specific keywords with fast lexical scoring.
3. **Collaborative Filtering (`src/retrieval/collaborative_filtering.py`):** Uses item-level behavioral similarity anchored on the top candidate match to surface books loved by readers with overlapping tastes.
4. **Reciprocal Rank Fusion (`src/retrieval/hybrid_engine.py`):** Merges all candidate lists using weighted RRF (`score = sum(weight / (60 + rank))`) so no single signal dominates unfairly.

### Stage 2 — Neural Cross-Encoder Reranking
5. **Cross-Encoder Reranker (`src/reranker/reranker.py`):** Evaluates `(query, book_description)` pairs jointly using `cross-encoder/ms-marco-MiniLM-L-6-v2` for fine-grained contextual relevance before returning the final Top-K books.

---

## Dataset & Catalog

- **Total Catalog:** **15,475 curated books** across **7,513 unique authors** (`data/books_cleaned.csv`).
- **Sources:**
  - Core global catalog derived from Goodreads *Best Books Ever* (`data/raw_books.csv`), cleaned and deduplicated (`src/utils/clean_data.py`).
  - Recent popular releases synced via Open Library & Wikipedia (`src/utils/sync_recent_books.py`).
  - Dedicated Indian literature & author expansion merged from Goodreads and Open Library (`src/utils/merge_indian_books.py`, `src/utils/sync_indian_books_ol.py`).
- **Author Metadata (`data/authors_meta.json`):** **190 enriched author profiles** with Wikipedia/Open Library portraits, biographies, genre breakdowns, and rating statistics (`src/utils/fetch_authors_meta.py`).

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
│   ├── raw_books.csv               # Base raw dataset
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

## Author

**Simran Chaudhary**
- Creator & Developer of ShelfKnows
- GitHub: [@its-simran-ch](https://github.com/its-simran-ch)
- Live App: [shelf-knows.vercel.app](https://shelf-knows.vercel.app)

---

<div align="center">
  <sub>Built with curiosity, late-night tea, and a love for thoughtful stories.</sub>
</div>
