import sys
import os
import time
import urllib.request
import re
import html
import json
import pandas as pd
from typing import List, Optional
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# Ensure project root is in path
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from src.retrieval.hybrid_engine import HybridRetrievalEngine
from src.reranker.reranker import NeuralReranker
from src.reranker.explainer import RecommendationExplainer
from src.utils.synopsis_enricher import synopsis_enricher

# Initialize FastAPI application
app = FastAPI(
    title="ShelfKnows API",
    description="Production Hybrid AI Book Recommendation & Discovery Engine",
    version="1.0.0"
)

# Allow frontend applications to communicate with this backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global model state
hybrid_engine = None
reranker = None
explainer = None

@app.on_event("startup")
def startup_event():
    """
    Loads all AI models into memory once when the server starts up.
    """
    global hybrid_engine, reranker, explainer
    print("Starting up ShelfKnows Backend Services...")
    hybrid_engine = HybridRetrievalEngine()
    reranker = NeuralReranker()
    explainer = RecommendationExplainer()
    print("All models loaded into memory. Server is ready.")

# --- Pydantic Request & Response Schemas ---

class RecommendationRequest(BaseModel):
    query: str = Field(..., example="books about space exploration and philosophical depth")
    top_k: int = Field(default=5, ge=1, le=20, example=5)
    rerank: bool = Field(default=True, example=True)

class ShelfRecommendationRequest(BaseModel):
    shelf_titles: List[str] = Field(default_factory=list)
    top_k: int = Field(default=5, ge=1, le=20, example=5)

class AskBookRequest(BaseModel):
    title: str
    authors: Optional[str] = ""
    genres: Optional[str] = ""
    description: Optional[str] = ""
    query: Optional[str] = ""
    shelf_titles: Optional[List[str]] = None

class AskBookResponse(BaseModel):
    title: str
    answer: str
    powered_by: str
    latency_ms: float

class BookResponse(BaseModel):
    book_id: Optional[int] = None
    title: str
    authors: str
    published_year: Optional[int] = None
    pages: Optional[int] = None
    genres: str
    average_rating: float
    ratings_count: Optional[int] = None
    description: Optional[str] = None
    image_url: Optional[str] = None
    ai_explanation: Optional[str] = None

class PickyChatTurn(BaseModel):
    role: str
    content: str

class PickyChatRequest(BaseModel):
    message: str
    history: List[PickyChatTurn] = Field(default_factory=list)
    use_saved_shelf: bool = False
    saved_shelf_titles: List[str] = Field(default_factory=list)

class PickyChatResponse(BaseModel):
    reply: str
    books: List[BookResponse] = Field(default_factory=list)
    powered_by: str
    latency_ms: float

class RecommendationResponse(BaseModel):
    query: str
    total_results: int
    latency_ms: float
    personalized: bool = False
    recommendations: List[BookResponse]


def _build_shelf_taste_vector(shelf_titles: Optional[List[str]], df_ref: pd.DataFrame, vector_engine) -> Optional[np.ndarray]:
    """Compute a normalized mean 384D embedding from the user's saved shelf books."""
    if not shelf_titles or df_ref is None or vector_engine is None or 'title' not in df_ref.columns:
        return None
    wanted = {str(t).strip().lower() for t in shelf_titles if t and str(t).strip()}
    if not wanted:
        return None

    def _title_matches(db_title: str) -> bool:
        t = str(db_title or "").strip().lower()
        if t in wanted:
            return True
        base = t.split(":")[0].split(" (")[0].strip()
        return base in wanted

    matched_ids = [
        str(int(row['book_id']))
        for _, row in df_ref[df_ref['title'].apply(_title_matches)].iterrows()
        if pd.notna(row.get('book_id'))
    ]
    if not matched_ids:
        return None

    try:
        res = vector_engine.collection.get(ids=matched_ids[:30], include=["embeddings"])
        embs = res.get("embeddings")
        if embs is None or len(embs) == 0:
            return None
        vec = np.mean(np.array(embs, dtype=np.float32), axis=0)
        norm = np.linalg.norm(vec)
        return vec / norm if norm > 0 else None
    except Exception:
        return None


def _hydrate_books_from_df(candidates: List[dict], df_ref: Optional[pd.DataFrame]) -> None:
    """Hydrate missing description, ratings_count, published_year, and image_url from DataFrame."""
    if df_ref is None or 'book_id' not in df_ref.columns:
        return
    desc_by_id = df_ref.set_index('book_id')['description'].to_dict() if 'description' in df_ref.columns else {}
    ratings_by_id = df_ref.set_index('book_id')['ratings_count'].to_dict() if 'ratings_count' in df_ref.columns else {}
    year_by_id = df_ref.set_index('book_id')['published_year'].to_dict() if 'published_year' in df_ref.columns else {}
    pages_by_id = df_ref.set_index('book_id')['pages'].to_dict() if 'pages' in df_ref.columns else {}
    for c in candidates:
        bid = c.get('book_id')
        if not c.get('description') and bid in desc_by_id:
            val = desc_by_id[bid]
            if pd.notna(val) and str(val).strip():
                c['description'] = str(val).strip()
        if c.get('ratings_count') is None and bid in ratings_by_id:
            r_val = ratings_by_id[bid]
            if pd.notna(r_val):
                c['ratings_count'] = int(float(r_val))
        if c.get('published_year') is None and bid in year_by_id:
            y_val = year_by_id[bid]
            if pd.notna(y_val):
                c['published_year'] = int(float(y_val))
        if c.get('pages') is None and bid in pages_by_id:
            p_val = pages_by_id[bid]
            if pd.notna(p_val):
                c['pages'] = int(float(p_val))


def _get_shelf_recommendations(shelf_titles: List[str], df_ref: Optional[pd.DataFrame], vector_engine, top_k: int = 5) -> List[dict]:
    """Return top_k new books matching the user's saved shelf taste vector, excluding already-saved titles."""
    taste_vec = _build_shelf_taste_vector(shelf_titles, df_ref, vector_engine)
    if taste_vec is None or vector_engine is None:
        return []

    saved_keys = set()
    for t in shelf_titles:
        low = str(t or "").strip().lower()
        if low:
            saved_keys.add(low)
            saved_keys.add(low.split(":")[0].split(" (")[0].strip())

    res = vector_engine.collection.query(
        query_embeddings=[taste_vec.tolist()],
        n_results=max(top_k * 6, 30),
        include=["metadatas", "distances"],
    )
    ids = (res.get("ids") or [[]])[0]
    metas = (res.get("metadatas") or [[]])[0]

    picks = []
    seen_titles = set()
    for bid_str, meta in zip(ids, metas):
        if not meta:
            continue
        title = str(meta.get("title", "")).strip()
        if not title:
            continue
        low = title.lower()
        base = low.split(":")[0].split(" (")[0].strip()
        if low in saved_keys or base in saved_keys or low in seen_titles:
            continue
        seen_titles.add(low)
        try:
            bid = int(bid_str)
        except Exception:
            bid = meta.get("book_id")
        picks.append({
            "book_id": bid,
            "title": title,
            "authors": meta.get("authors", "Unknown Author"),
            "genres": meta.get("genres", "Fiction"),
            "average_rating": float(meta.get("average_rating", 4.0) or 4.0),
            "image_url": meta.get("image_url"),
            "published_year": meta.get("published_year"),
            "ratings_count": meta.get("ratings_count"),
            "ai_explanation": "Picked for you based on the themes, tone, and genres of the books saved in Your Shelf.",
        })
        if len(picks) >= top_k:
            break

    _hydrate_books_from_df(picks, df_ref)
    return picks


def _strip_query_prefix(query: str, prefixes: tuple) -> tuple:
    low = str(query or "").strip().lower()
    for p in prefixes:
        if low.startswith(p):
            return str(query).strip()[len(p):].strip().strip('"\''), True
    return str(query or "").strip().strip('"\''), False


def _meta_to_book_dict(bid_str, meta: dict, explanation: str) -> dict:
    try:
        bid = int(bid_str)
    except Exception:
        bid = meta.get("book_id")
    return {
        "book_id": bid,
        "title": str(meta.get("title", "")).strip(),
        "authors": meta.get("authors", "Unknown Author"),
        "genres": meta.get("genres", "Fiction"),
        "average_rating": float(meta.get("average_rating", 4.0) or 4.0),
        "image_url": meta.get("image_url"),
        "published_year": meta.get("published_year"),
        "ratings_count": meta.get("ratings_count"),
        "ai_explanation": explanation,
    }


def _find_seed_book_by_query(query: str, df_ref: Optional[pd.DataFrame]) -> tuple:
    """Detect if query refers to a catalog book title (or 'books like <title>')."""
    if df_ref is None or 'title' not in df_ref.columns:
        return None, False
    prefixes = ("books like ", "book like ", "similar to ", "books similar to ", "reads like ", "something like ")
    candidate, is_like = _strip_query_prefix(query, prefixes)
    c_low = candidate.lower().strip()
    if len(c_low) < 3:
        return None, False

    import re
    c_clean = re.sub(r'[^a-z0-9]+', ' ', c_low).strip()
    titles = df_ref['title'].fillna('').astype(str)
    exact = df_ref[titles.str.strip().str.lower() == c_low]
    if exact.empty:
        base_titles = titles.str.strip().str.lower().str.split(':').str[0].str.split(' \\(').str[0].str.strip()
        base_clean = base_titles.apply(lambda s: re.sub(r'[^a-z0-9]+', ' ', s).strip())
        exact = df_ref[base_clean == c_clean]
    if exact.empty and len(c_clean.split()) >= 2:
        full_clean = titles.apply(lambda s: re.sub(r'[^a-z0-9]+', ' ', s.lower()).strip())
        exact = df_ref[full_clean.str.startswith(c_clean + ' ')]
    if exact.empty and is_like and len(c_low) >= 5:
        exact = df_ref[titles.str.lower().str.contains(c_low, regex=False)]

    if exact.empty:
        return None, False
    if 'ratings_count' in exact.columns:
        exact = exact.sort_values(by='ratings_count', ascending=False, na_position='last')
    return exact.iloc[0].to_dict(), is_like


def _recommend_by_seed_book(seed_book: dict, exclude_seed: bool, df_ref: Optional[pd.DataFrame], vector_engine, top_k: int) -> List[dict]:
    """Recommend books using the seed book's own ChromaDB content embedding."""
    if vector_engine is None or pd.isna(seed_book.get('book_id')):
        return []
    seed_id = str(int(seed_book['book_id']))
    seed_title = str(seed_book.get('title', '')).strip()
    seed_author = str(seed_book.get('authors', 'Unknown Author')).strip()
    seed_base = seed_title.lower().split(':')[0].split(' (')[0].strip()

    res = vector_engine.collection.get(ids=[seed_id], include=["embeddings"])
    embs = res.get("embeddings")
    if embs is None or len(embs) == 0:
        return []

    q_res = vector_engine.collection.query(
        query_embeddings=[list(embs[0])],
        n_results=max(top_k * 5, 30),
        include=["metadatas"],
    )
    ids = (q_res.get("ids") or [[]])[0]
    metas = (q_res.get("metadatas") or [[]])[0]

    results = []
    seen = set()
    if not exclude_seed:
        seed_copy = dict(seed_book)
        seed_copy["book_id"] = int(seed_book["book_id"])
        seed_copy["ai_explanation"] = (
            f"Exact match for '{seed_title}' by {seed_author} — followed by books with similar themes and content."
        )
        results.append(seed_copy)
        seen.add(seed_title.lower())

    for bid_str, meta in zip(ids, metas):
        if len(results) >= top_k:
            break
        if not meta:
            continue
        t = str(meta.get("title", "")).strip()
        if not t:
            continue
        t_low = t.lower()
        t_base = t_low.split(':')[0].split(' (')[0].strip()
        if t_low in seen or (exclude_seed and (t_low == seed_title.lower() or t_base == seed_base)):
            continue
        seen.add(t_low)
        genres = str(meta.get("genres", "Fiction"))
        explanation = f"Recommended because its themes, tone, and genres ({genres}) closely match '{seed_title}' by {seed_author}."
        results.append(_meta_to_book_dict(bid_str, meta, explanation))

    _hydrate_books_from_df(results, df_ref)
    return results[:top_k]


def _recommend_by_author(query: str, df_ref: Optional[pd.DataFrame], top_k: int) -> List[dict]:
    """Detect if query is an author name (or 'books by <author>') and return their top books."""
    if df_ref is None or 'authors' not in df_ref.columns:
        return []
    prefixes = ("books by ", "novels by ", "written by ", "author ")
    candidate, _ = _strip_query_prefix(query, prefixes)
    c_low = candidate.lower().strip()
    if len(c_low) < 3:
        return []

    def _has_author(authors_val: str) -> bool:
        parts = [a.strip().lower() for a in str(authors_val or "").split(",") if a.strip()]
        return c_low in parts

    matched = df_ref[df_ref['authors'].apply(_has_author)].copy()
    if matched.empty:
        return []

    if 'ratings_count' in matched.columns:
        matched = matched.sort_values(by=['average_rating', 'ratings_count'], ascending=[False, False], na_position='last')
    matched = matched.drop_duplicates(subset=['title']).head(top_k)

    results = []
    for _, row in matched.iterrows():
        b = row.to_dict()
        b["ai_explanation"] = f"Written by {b.get('authors', candidate)} — matching your search for this author's work."
        results.append(b)
    return results


def _smart_title_or_author_search(query: str, df_ref: Optional[pd.DataFrame], vector_engine, top_k: int) -> Optional[List[dict]]:
    """Route book-title or author-name queries to content-based similarity before falling back to mood search."""
    seed_book, is_like = _find_seed_book_by_query(query, df_ref)
    if seed_book is not None:
        picks = _recommend_by_seed_book(seed_book, exclude_seed=is_like, df_ref=df_ref, vector_engine=vector_engine, top_k=top_k)
        if picks:
            return picks

    author_picks = _recommend_by_author(query, df_ref, top_k)
    if author_picks:
        return author_picks

    return None

# --- API Endpoints ---

@app.get("/")
def root():
    return {
        "message": "Welcome to ShelfKnows AI API!",
        "documentation": "/docs"
    }


@app.get("/health")
def health_check():
    """
    Health check endpoint to verify backend service status.
    """
    return {
        "status": "healthy",
        "service": "ShelfKnows API",
        "models_loaded": hybrid_engine is not None and reranker is not None
    }

@app.post("/api/recommend", response_model=RecommendationResponse)
def get_recommendations(req: RecommendationRequest):
    """
    End-to-End Recommendation Pipeline:
    1. Stage 1: Weighted Hybrid Retrieval (Vector + BM25 + RRF)
    2. Stage 2: Neural Cross-Encoder Reranking (relevance-ordered)
    3. Stage 3: Explainable AI Rationale Generation
    """
    if not hybrid_engine or not reranker or not explainer:
        raise HTTPException(status_code=503, detail="Models are still loading into memory.")

    start_time = time.time()

    try:
        df_ref = hybrid_engine.bm25_engine.df if hybrid_engine.bm25_engine else None
        smart_picks = _smart_title_or_author_search(req.query, df_ref, hybrid_engine.vector_engine, req.top_k)
        if smart_picks is not None:
            elapsed_ms = round((time.time() - start_time) * 1000, 2)
            formatted_smart = [
                BookResponse(
                    book_id=int(b['book_id']) if b.get('book_id') is not None and pd.notna(b.get('book_id')) else None,
                    title=b.get('title', 'Unknown Title'),
                    authors=b.get('authors', 'Unknown Author'),
                    published_year=int(float(b['published_year'])) if b.get('published_year') is not None and pd.notna(b.get('published_year')) and str(b.get('published_year')).strip() != '' else None,
                    pages=int(float(b['pages'])) if b.get('pages') is not None and pd.notna(b.get('pages')) and str(b.get('pages')).strip() != '' else None,
                    genres=b.get('genres', 'Fiction'),
                    average_rating=float(b.get('average_rating', 4.0)),
                    ratings_count=int(float(b['ratings_count'])) if b.get('ratings_count') is not None and pd.notna(b.get('ratings_count')) and str(b.get('ratings_count')).strip() != '' else None,
                    description=synopsis_enricher.get_synopsis(b),
                    image_url=b.get('image_url'),
                    ai_explanation=b.get('ai_explanation')
                )
                for b in smart_picks
            ]
            return RecommendationResponse(
                query=req.query,
                total_results=len(formatted_smart),
                latency_ms=elapsed_ms,
                personalized=False,
                recommendations=formatted_smart
            )

        # Stage 1: Fast Hybrid Retrieval (skip random simulated CF for mood relevance)
        candidate_pool_size = max(req.top_k * 5, 25)
        candidates = hybrid_engine.search(req.query, top_k=candidate_pool_size, include_cf=False)

        if not candidates:
            return RecommendationResponse(
                query=req.query,
                total_results=0,
                latency_ms=round((time.time() - start_time) * 1000, 2),
                recommendations=[]
            )

        # Hydrate real descriptions, ratings_count, and published_year from books_cleaned.csv for vector-only candidates
        _hydrate_books_from_df(candidates, df_ref)

        # Stage 2: Neural Cross-Encoder Reranking
        if req.rerank:
            final_books = reranker.rerank(req.query, candidates, top_k=req.top_k)
        else:
            final_books = candidates[:req.top_k]

        # Stage 3: Attach Explainable AI Rationale
        explained_books = explainer.attach_explanations(req.query, final_books)

        elapsed_ms = round((time.time() - start_time) * 1000, 2)

        # Format response
        formatted_recommendations = [
            BookResponse(
                book_id=b.get('book_id'),
                title=b.get('title', 'Unknown Title'),
                authors=b.get('authors', 'Unknown Author'),
                published_year=int(b['published_year']) if b.get('published_year') is not None and str(b.get('published_year')).strip() != '' else None,
                pages=int(float(b['pages'])) if b.get('pages') is not None and pd.notna(b.get('pages')) and str(b.get('pages')).strip() != '' else None,
                genres=b.get('genres', 'Fiction'),
                average_rating=float(b.get('average_rating', 4.0)),
                ratings_count=int(float(b['ratings_count'])) if b.get('ratings_count') is not None and str(b.get('ratings_count')).strip() != '' else None,
                description=synopsis_enricher.get_synopsis(b),
                image_url=b.get('image_url'),
                ai_explanation=b.get('ai_explanation')
            )
            for b in explained_books
        ]

        return RecommendationResponse(
            query=req.query,
            total_results=len(formatted_recommendations),
            latency_ms=elapsed_ms,
            personalized=False,
            recommendations=formatted_recommendations
        )
    except Exception as e:
        import traceback
        print("❌ Error in recommendation pipeline:")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Recommendation engine error: {str(e)}")


@app.post("/api/recommend-for-shelf", response_model=RecommendationResponse)
def get_shelf_recommendations(req: ShelfRecommendationRequest):
    """
    Return Top-K personalized book recommendations based on the user's saved shelf taste vector.
    """
    if not hybrid_engine or not synopsis_enricher:
        raise HTTPException(status_code=503, detail="Models are still loading into memory.")

    start_time = time.time()
    try:
        df_ref = hybrid_engine.bm25_engine.df if hybrid_engine.bm25_engine else None
        picks = _get_shelf_recommendations(
            req.shelf_titles,
            df_ref,
            hybrid_engine.vector_engine,
            top_k=req.top_k,
        )
        elapsed_ms = round((time.time() - start_time) * 1000, 2)
        formatted = [
            BookResponse(
                book_id=b.get('book_id'),
                title=b.get('title', 'Unknown Title'),
                authors=b.get('authors', 'Unknown Author'),
                published_year=int(b['published_year']) if b.get('published_year') is not None and str(b.get('published_year')).strip() != '' else None,
                pages=int(float(b['pages'])) if b.get('pages') is not None and pd.notna(b.get('pages')) and str(b.get('pages')).strip() != '' else None,
                genres=b.get('genres', 'Fiction'),
                average_rating=float(b.get('average_rating', 4.0)),
                ratings_count=int(float(b['ratings_count'])) if b.get('ratings_count') is not None and str(b.get('ratings_count')).strip() != '' else None,
                description=synopsis_enricher.get_synopsis(b),
                image_url=b.get('image_url'),
                ai_explanation=b.get('ai_explanation')
            )
            for b in picks
        ]
        return RecommendationResponse(
            query="Your Shelf",
            total_results=len(formatted),
            latency_ms=elapsed_ms,
            personalized=len(formatted) > 0,
            recommendations=formatted
        )
    except Exception as e:
        import traceback
        print("❌ Error in shelf recommendation pipeline:")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Shelf recommendation error: {str(e)}")


@app.post("/api/ask-ai", response_model=AskBookResponse)
def ask_ai_about_book(req: AskBookRequest):
    """
    On-demand Gemini LLM endpoint answering 'Should I read this book?' for a specific book.
    """
    if not explainer:
        raise HTTPException(status_code=503, detail="Explainer is still loading into memory.")

    start_time = time.time()
    answer, powered_by = explainer.ask_about_book(
        title=req.title,
        authors=req.authors or "",
        genres=req.genres or "",
        description=req.description or "",
        query=req.query or "",
        shelf_titles=req.shelf_titles or [],
    )
    elapsed_ms = round((time.time() - start_time) * 1000, 2)
    return AskBookResponse(
        title=req.title,
        answer=answer,
        powered_by=powered_by,
        latency_ms=elapsed_ms,
    )


def _format_picky_book(row_dict: dict) -> dict:
    """Normalize a book record from df or hybrid_engine into BookResponse shape."""
    title = str(row_dict.get("title") or "Untitled")
    authors_val = str(row_dict.get("authors") or "Unknown Author")
    genres_val = str(row_dict.get("genres") or "Fiction")
    rating_raw = row_dict.get("average_rating")
    rating_val = float(rating_raw) if pd.notna(rating_raw) else 4.0
    pages_raw = row_dict.get("pages")
    year_raw = row_dict.get("published_year")
    rc_raw = row_dict.get("ratings_count")
    img_raw = row_dict.get("image_url")
    img_val = str(img_raw) if pd.notna(img_raw) and str(img_raw).startswith("http") else None
    return {
        "book_id": int(row_dict["book_id"]) if pd.notna(row_dict.get("book_id")) else None,
        "title": title,
        "authors": authors_val,
        "published_year": int(float(year_raw)) if pd.notna(year_raw) else None,
        "pages": int(float(pages_raw)) if pd.notna(pages_raw) else None,
        "genres": genres_val,
        "average_rating": round(rating_val, 2),
        "ratings_count": int(float(rc_raw)) if pd.notna(rc_raw) else None,
        "description": synopsis_enricher.get_synopsis(row_dict),
        "image_url": img_val,
    }


@app.post("/api/picky/chat", response_model=PickyChatResponse)
def chat_with_picky(req: PickyChatRequest):
    """
    Grounded RAG chat endpoint for Picky, ShelfKnows' AI Book Companion.
    Retrieves real books/authors from ShelfKnows dataset before generating a reply.
    """
    if not hybrid_engine or not explainer or hybrid_engine.bm25_engine.df is None:
        raise HTTPException(status_code=503, detail="ShelfKnows AI is still loading into memory.")

    msg = (req.message or "").strip()
    if not msg:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    start_time = time.time()
    df = hybrid_engine.bm25_engine.df
    shelf_titles = req.saved_shelf_titles if req.use_saved_shelf else []

    # 1. Detect optional page-count constraint (e.g., "under 250 pages", "short read")
    max_pages = None
    page_match = re.search(r"(?:under|below|less than|<|max)\s*(\d{2,4})\s*pages?", msg, re.IGNORECASE)
    if page_match:
        max_pages = int(page_match.group(1))
    elif re.search(r"\b(?:short|quick|brief)\s+(?:book|books|read|reads)\b", msg, re.IGNORECASE):
        max_pages = 250

    # 2. Gather grounded candidates (direct author/title match + semantic/BM25 hybrid search)
    candidates = []
    seen_titles = set()

    def _add_candidate(book_dict: dict):
        t_key = str(book_dict.get("title") or "").strip().lower()
        if not t_key or t_key in seen_titles:
            return
        if max_pages is not None:
            p = book_dict.get("pages")
            if p is None or p <= 0 or p > max_pages:
                return
        seen_titles.add(t_key)
        candidates.append(book_dict)

    direct_matches = _smart_title_or_author_search(msg, df, hybrid_engine.vector_engine, top_k=12)
    if direct_matches:
        _hydrate_books_from_df(direct_matches, df)
        for b in direct_matches:
            _add_candidate(_format_picky_book(b))

    search_query = msg
    if shelf_titles and re.search(r"\b(?:shelf|saved|my books|similar to what i)\b", msg, re.IGNORECASE):
        search_query = f"{msg} {' '.join(shelf_titles[:4])}"

    hybrid_hits = hybrid_engine.search(search_query, top_k=50 if max_pages else 12)
    _hydrate_books_from_df(hybrid_hits, df)
    for b in hybrid_hits:
        _add_candidate(_format_picky_book(b))
        if len(candidates) >= 8:
            break

    # Fallback: if a strict page limit left 0 candidates, pick top-rated matching books within page limit from df
    if not candidates and max_pages is not None and 'pages' in df.columns:
        short_df = df.copy()
        short_df['_p'] = pd.to_numeric(short_df['pages'], errors='coerce')
        short_df = short_df[(short_df['_p'] > 0) & (short_df['_p'] <= max_pages)]
        if 'average_rating' in short_df.columns:
            short_df = short_df.sort_values(by=['average_rating', 'ratings_count'], ascending=[False, False])
        for _, row in short_df.head(8).iterrows():
            _add_candidate(_format_picky_book(row.to_dict()))

    # 3. Load matching author bios from data/authors_meta.json
    author_context = []
    meta_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../data/authors_meta.json"))
    if os.path.exists(meta_path):
        try:
            with open(meta_path, "r", encoding="utf-8") as f:
                authors_meta = json.load(f)
            msg_lower = msg.lower()
            candidate_authors = {
                str(b.get("authors") or "").split(",")[0].strip()
                for b in candidates[:4]
            }
            for a_name, a_info in authors_meta.items():
                if a_name.lower() in msg_lower or a_name in candidate_authors:
                    author_context.append({"name": a_name, "bio": a_info.get("bio", "")})
                    if len(author_context) >= 3:
                        break
        except Exception:
            pass

    catalog_stats = {
        "total_books": int(df["title"].nunique()),
        "total_authors": 9140,
    }

    reply, powered_by = explainer.chat_with_picky(
        message=msg,
        history=[{"role": t.role, "content": t.content} for t in req.history],
        candidate_books=candidates[:4],
        author_context=author_context,
        catalog_stats=catalog_stats,
        shelf_titles=shelf_titles,
    )

    book_cards = [BookResponse(**b) for b in candidates[:4]]
    elapsed_ms = round((time.time() - start_time) * 1000, 2)
    return PickyChatResponse(
        reply=reply,
        books=book_cards,
        powered_by=powered_by,
        latency_ms=elapsed_ms,
    )

def _compute_author_stats(sub_df: pd.DataFrame) -> dict:
    """Compute total_ratings, weighted avg_rating, and top 4 genres for an author's books."""
    rc = pd.to_numeric(sub_df["ratings_count"], errors="coerce").fillna(0.0) if "ratings_count" in sub_df.columns else pd.Series([0.0] * len(sub_df), index=sub_df.index)
    ar = pd.to_numeric(sub_df["average_rating"], errors="coerce") if "average_rating" in sub_df.columns else pd.Series([4.0] * len(sub_df), index=sub_df.index)
    total_ratings = int(rc.sum())
    valid_mask = ar.notna()
    if total_ratings > 0 and valid_mask.any():
        weighted_sum = float((ar[valid_mask] * rc[valid_mask]).sum())
        rc_valid_sum = float(rc[valid_mask].sum())
        avg_rating = round(weighted_sum / rc_valid_sum, 2) if rc_valid_sum > 0 else round(float(ar[valid_mask].mean()), 2)
    elif valid_mask.any():
        avg_rating = round(float(ar[valid_mask].mean()), 2)
    else:
        avg_rating = 0.0

    genre_counts = {}
    if "genres" in sub_df.columns:
        for val in sub_df["genres"].dropna().astype(str):
            for part in val.split(","):
                g = part.strip()
                if g:
                    genre_counts[g] = genre_counts.get(g, 0) + 1
    top_genres = [g for g, _ in sorted(genre_counts.items(), key=lambda item: (-item[1], item[0]))[:4]]
    return {
        "total_ratings": total_ratings,
        "avg_rating": avg_rating,
        "top_genres": top_genres,
    }


_NON_AUTHOR_ROLE_RE = re.compile(
    r"\((?:preface|introduction|intro|translator|trans\.?|foreword|afterword|editor|ed\.?|illustrator|illus\.?|narrator|adapted|contributor|with|cover|notes|commentary)\b",
    re.IGNORECASE,
)


def _is_clean_showcase_author(name: str, primary_count: int, book_count: int) -> bool:
    """Exclude translators/preface/non-Latin credits and 1-book secondary hitchhikers from Top 80."""
    if not name or not re.search(r"[A-Za-z]", name):
        return False
    if _NON_AUTHOR_ROLE_RE.search(name):
        return False
    return primary_count >= 1 or book_count >= 2


@app.get("/api/authors/popular")
def get_popular_authors(q: Optional[str] = None, limit: int = 80):
    authors_meta = {}
    meta_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../data/authors_meta.json"))
    if os.path.exists(meta_path):
        with open(meta_path, "r", encoding="utf-8") as f:
            authors_meta = json.load(f)
    
    
    """
    Returns popular authors in the Goodreads dataset with book counts and top genre.
    Supports query parameter 'q' to search authors by name.
    """
    if not hybrid_engine or not hybrid_engine.bm25_engine or hybrid_engine.bm25_engine.df is None:
        raise HTTPException(status_code=503, detail="Dataset is still loading into memory.")

    df = hybrid_engine.bm25_engine.df.drop_duplicates(subset=['title']).copy()
    df['_primary_author'] = df['authors'].fillna('').astype(str).str.split(',').str[0].str.strip()
    df_exploded = df.assign(
        single_author=df['authors'].fillna('').astype(str).str.split(',')
    ).explode('single_author')
    df_exploded['single_author'] = df_exploded['single_author'].str.strip()
    df_exploded['is_primary'] = (df_exploded['single_author'] == df_exploded['_primary_author']).astype(int)
    df_exploded = df_exploded[
        (df_exploded['single_author'] != '') &
        (df_exploded['single_author'].str.lower() != 'unknown author')
    ].drop_duplicates(subset=['title', 'single_author'])

    has_query = bool(q and q.strip())
    if has_query:
        search_term = q.strip()
        target_df = df_exploded[df_exploded['single_author'].str.contains(search_term, case=False, na=False, regex=False)]
    else:
        target_df = df_exploded

    target_df = target_df.copy()
    target_df['_rc'] = pd.to_numeric(target_df['ratings_count'], errors='coerce').fillna(0.0) if 'ratings_count' in target_df.columns else 0.0
    target_df['_ar'] = pd.to_numeric(target_df['average_rating'], errors='coerce').fillna(4.0) if 'average_rating' in target_df.columns else 4.0
    target_df['_yr'] = pd.to_numeric(target_df['published_year'], errors='coerce').fillna(0.0) if 'published_year' in target_df.columns else 0.0

    grouped = target_df.groupby('single_author', as_index=False).agg(
        book_count=('title', 'count'),
        primary_count=('is_primary', 'sum'),
        total_ratings=('_rc', 'sum'),
        avg_rating=('_ar', 'mean'),
        latest_year=('_yr', 'max'),
    )
    if not has_query:
        grouped = grouped[
            grouped.apply(
                lambda r: _is_clean_showcase_author(str(r['single_author']), int(r['primary_count']), int(r['book_count'])),
                axis=1,
            )
        ]
    grouped['popularity_score'] = (
        grouped['total_ratings'] * grouped['avg_rating'] * grouped['latest_year'].apply(lambda y: 1.5 if y >= 2021 else 1.0)
    ) + grouped['book_count']
    grouped = grouped.sort_values(by=['popularity_score', 'book_count'], ascending=[False, False])

    popular_list = []
    for _, g_row in grouped.head(limit).iterrows():
        author = str(g_row['single_author']).strip()
        if not author:
            continue
        sub = target_df[target_df['single_author'] == author]
        mode_genre = "Literary Fiction"
        if not sub['genres'].empty:
            genre_modes = sub['genres'].mode()
            if not genre_modes.empty and pd.notna(genre_modes.iloc[0]):
                mode_genre = str(genre_modes.iloc[0])

        stats = _compute_author_stats(sub)
        meta = authors_meta.get(author, {})
        popular_list.append({
            "name": author,
            "book_count": int(g_row['book_count']),
            "genre": mode_genre,
            "top_genres": stats["top_genres"],
            "total_ratings": stats["total_ratings"],
            "avg_rating": stats["avg_rating"],
            "photo_url": meta.get("photo_url"),
            "bio": meta.get("bio", "")
        })

    return {
        "total": len(popular_list),
        "authors": popular_list
    }

@app.get("/api/authors/books")
def get_books_by_author(author: str, limit: int = 500):
    """
    Returns top unique books by the specified author from the dataset,
    sorted by rating and popularity (ratings count).
    """
    if not hybrid_engine or not hybrid_engine.bm25_engine or hybrid_engine.bm25_engine.df is None:
        raise HTTPException(status_code=503, detail="Dataset is still loading into memory.")

    if not author or not author.strip():
        raise HTTPException(status_code=400, detail="Author name parameter is required.")

    df = hybrid_engine.bm25_engine.df
    target_author = author.strip().lower()
    exact_mask = df['authors'].fillna('').astype(str).apply(
        lambda s: any(part.strip().lower() == target_author for part in s.split(','))
    )
    matches = df[exact_mask].drop_duplicates(subset=['title'])
    if matches.empty:
        matches = df[df['authors'].str.contains(author.strip(), case=False, na=False, regex=False)].drop_duplicates(subset=['title'])

    if matches.empty:
        return {
            "author": author,
            "total_books": 0,
            "books": []
        }

    # Sort by average_rating descending (highest rating first), then ratings_count
    if "average_rating" in matches.columns and "ratings_count" in matches.columns:
        matches = matches.sort_values(by=["average_rating", "ratings_count"], ascending=[False, False])
    elif "average_rating" in matches.columns:
        matches = matches.sort_values(by="average_rating", ascending=False)
    elif "ratings_count" in matches.columns:
        matches = matches.sort_values(by="ratings_count", ascending=False)

    books = []
    for _, row in matches.head(limit).iterrows():
        title = str(row['title']) if pd.notna(row.get('title')) else "Untitled"
        authors_val = str(row['authors']) if pd.notna(row.get('authors')) else author
        genres_val = str(row['genres']) if pd.notna(row.get('genres')) else "Fiction"
        rating_val = float(row['average_rating']) if pd.notna(row.get('average_rating')) else 4.0
        desc_val = str(row['description']) if pd.notna(row.get('description')) and len(str(row.get('description')).strip()) > 15 else f"A celebrated work by {authors_val} exploring captivating themes, rich character depth, and narrative resonance."
        img_val = str(row['image_url']) if pd.notna(row.get('image_url')) and str(row.get('image_url')).startswith("http") else None

        books.append({
            "book_id": int(row['book_id']) if pd.notna(row.get('book_id')) else None,
            "title": title,
            "authors": authors_val,
            "published_year": int(row['published_year']) if pd.notna(row.get('published_year')) else None,
            "pages": int(float(row['pages'])) if pd.notna(row.get('pages')) else None,
            "genres": genres_val,
            "average_rating": round(rating_val, 2),
            "ratings_count": int(float(row['ratings_count'])) if pd.notna(row.get('ratings_count')) else None,
            "description": synopsis_enricher.get_synopsis(row.to_dict()),
            "image_url": img_val
        })

    author_stats = _compute_author_stats(matches)
    return {
        "author": author,
        "total_books": len(books),
        "total_available": int(len(matches)),
        "total_ratings": author_stats["total_ratings"],
        "avg_rating": author_stats["avg_rating"],
        "top_genres": author_stats["top_genres"],
        "books": books
    }

@app.get("/api/genres/books")
def get_books_by_genre(genre: str, limit: int = 20):
    """
    Returns approx. 20 top-rated, celebrated books for the requested genre from the dataset.
    """
    if not hybrid_engine or not hybrid_engine.bm25_engine or hybrid_engine.bm25_engine.df is None:
        raise HTTPException(status_code=503, detail="Dataset is still loading into memory.")

    if not genre or not genre.strip():
        raise HTTPException(status_code=400, detail="Genre parameter is required.")

    genre_clean = genre.strip()
    df = hybrid_engine.bm25_engine.df.drop_duplicates(subset=['title'])

    # Map user genre names to dataset keyword variations
    genre_lower = genre_clean.lower()
    if genre_lower in ["all", "all genres", "all genre", ""]:
        genre_clean = "All Genres"
        genre_patterns = [
            ("Fantasy & Magic", r"Fantasy & Magic|Fantasy|Magic"),
            ("Science Fiction", r"Sci-Fi & Dystopian|Sci-Fi|Dystopian|Science Fiction"),
            ("Mystery & Thriller", r"Mystery & Crime Thriller|Mystery|Thriller|Crime"),
            ("Romance", r"Romance & Drama|Romance|Drama"),
            ("History & Biography", r"History & Biography|History|Biography"),
            ("Business & Self-Help", r"Business & Self-Help|Business|Self-Help"),
            ("Technology & AI Science", r"Technology & AI Science|Technology|AI Science"),
            ("General Fiction", r"General Fiction|Fiction")
        ]
        mixed_rows = []
        for g_name, pattern in genre_patterns:
            sub = df[df['genres'].str.contains(pattern, case=False, na=False)]
            if "ratings_count" in sub.columns:
                sub_filtered = sub[(sub['average_rating'] >= 4.0) & (sub['ratings_count'] >= 500)]
                if len(sub_filtered) < 3:
                    sub_filtered = sub[sub['average_rating'] >= 3.8]
                sub_sorted = sub_filtered.sort_values(by=["average_rating", "ratings_count"], ascending=[False, False])
            else:
                sub_sorted = sub[sub['average_rating'] >= 3.8].sort_values(by="average_rating", ascending=False)
            mixed_rows.append(sub_sorted.head(3))

        top_books = pd.concat(mixed_rows).drop_duplicates(subset=['title']).head(limit)
    else:
        if "science fiction" in genre_lower or "sci-fi" in genre_lower:
            query_pattern = r"Sci-Fi & Dystopian|Sci-Fi|Dystopian|Science Fiction"
        elif "technology" in genre_lower or "ai" in genre_lower:
            query_pattern = r"Technology & AI Science|Technology|AI Science"
        elif "mystery" in genre_lower or "thriller" in genre_lower:
            query_pattern = r"Mystery & Crime Thriller|Mystery|Thriller|Crime"
        elif "romance" in genre_lower:
            query_pattern = r"Romance & Drama|Romance|Drama"
        elif "fantasy" in genre_lower:
            query_pattern = r"Fantasy & Magic|Fantasy|Magic"
        elif "history" in genre_lower or "biography" in genre_lower:
            query_pattern = r"History & Biography|History|Biography"
        elif "business" in genre_lower or "self-help" in genre_lower:
            query_pattern = r"Business & Self-Help|Business|Self-Help"
        elif "general" in genre_lower or "fiction" in genre_lower:
            query_pattern = r"General Fiction|Fiction"
        else:
            query_pattern = genre_clean

        matches = df[df['genres'].str.contains(query_pattern, case=False, na=False)]

        if matches.empty:
            matches = df

        # Prioritize well-read masterworks with solid ratings count
        if "ratings_count" in matches.columns:
            popular_matches = matches[(matches['average_rating'] >= 3.8) & (matches['ratings_count'] >= 500)].copy()
            if len(popular_matches) >= limit:
                valid_matches = popular_matches
            else:
                popular_matches_50 = matches[(matches['average_rating'] >= 3.8) & (matches['ratings_count'] >= 50)].copy()
                if len(popular_matches_50) >= limit:
                    valid_matches = popular_matches_50
                else:
                    valid_matches = matches[matches['average_rating'] >= 3.8].copy()
        else:
            valid_matches = matches[matches['average_rating'] >= 3.8].copy()

        if len(valid_matches) < limit:
            valid_matches = matches.copy()

        # Sort by highest rating first, and break ties with ratings count
        if "ratings_count" in valid_matches.columns:
            sorted_matches = valid_matches.sort_values(by=["average_rating", "ratings_count"], ascending=[False, False])
        else:
            sorted_matches = valid_matches.sort_values(by="average_rating", ascending=False)

        top_books = sorted_matches.head(limit)

    global explainer
    import importlib
    import src.reranker.explainer
    importlib.reload(src.reranker.explainer)
    from src.reranker.explainer import RecommendationExplainer
    explainer = RecommendationExplainer()

    results = []
    for idx, (_, row) in enumerate(top_books.iterrows()):
        book_dict = row.to_dict()
        title = str(row.get('title', 'Untitled'))
        authors = str(row.get('authors', 'Unknown Author'))
        rating = float(row.get('average_rating', 4.0)) if pd.notna(row.get('average_rating')) else 4.0
        ratings_count = int(row.get('ratings_count', 0)) if pd.notna(row.get('ratings_count')) else 0
        genres_val = str(row.get('genres', genre_clean))
        img = str(row.get('image_url')) if pd.notna(row.get('image_url')) and str(row.get('image_url')).startswith('http') else None
        
        # Enrich synopsis
        synopsis = synopsis_enricher.get_synopsis(book_dict)
        
        # Dynamic, meaningful AI curation rationale
        book_payload = {
            "title": title,
            "authors": authors,
            "genres": genres_val,
            "average_rating": rating,
            "ratings_count": ratings_count,
            "description": synopsis
        }
        why_picked = explainer.explain_genre(book_payload, genre_clean, index=idx)

        results.append({
            "book_id": int(row['book_id']) if pd.notna(row.get('book_id')) else None,
            "title": title,
            "authors": authors,
            "genres": genres_val,
            "average_rating": round(rating, 2),
            "ratings_count": ratings_count,
            "description": synopsis,
            "image_url": img,
            "ai_explanation": why_picked
        })

    return {
        "genre": genre_clean,
        "total_books": len(results),
        "books": results
    }

@app.get("/api/articles/preview")
def preview_article(url: str):
    """
    Extracts Open Graph metadata (title, description, cover image, platform) from an article URL
    (Substack, Medium, LinkedIn, or external blog).
    """
    if not url or not url.strip():
        raise HTTPException(status_code=400, detail="URL is required")

    clean_url = url.strip()
    if not clean_url.startswith(("http://", "https://")):
        clean_url = "https://" + clean_url

    # Detect platform
    lower_url = clean_url.lower()
    platform = "Substack"
    if "medium.com" in lower_url:
        platform = "Medium"
    elif "linkedin.com" in lower_url:
        platform = "LinkedIn"
    elif "substack.com" in lower_url:
        platform = "Substack"

    try:
        req = urllib.request.Request(
            clean_url,
            headers={
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
            }
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            raw_html = resp.read(512000).decode("utf-8", errors="ignore")

        def find_tag(prop_name: str) -> Optional[str]:
            patterns = [
                rf'<meta\s+[^>]*?(?:property|name)=["\']{re.escape(prop_name)}["\'][^>]*?content=["\'](.*?)["\']',
                rf'<meta\s+[^>]*?content=["\'](.*?)["\'][^>]*?(?:property|name)=["\']{re.escape(prop_name)}["\']',
            ]
            for p in patterns:
                m = re.search(p, raw_html, re.IGNORECASE | re.DOTALL)
                if m:
                    val = m.group(1).strip()
                    if val:
                        return html.unescape(val)
            return None

        title = find_tag("og:title") or find_tag("twitter:title")
        if not title:
            title_match = re.search(r'<title[^>]*>(.*?)</title>', raw_html, re.IGNORECASE | re.DOTALL)
            if title_match:
                title = html.unescape(title_match.group(1).strip())

        description = (
            find_tag("og:description")
            or find_tag("twitter:description")
            or find_tag("description")
        )
        image = find_tag("og:image") or find_tag("twitter:image")
        author = find_tag("author") or find_tag("article:author") or find_tag("twitter:creator")

        # Clean title suffix (e.g. " | Substack", " - Medium")
        if title:
            title = re.sub(r'\s*([|–—-])\s*(Substack|Medium|LinkedIn).*$', '', title, flags=re.IGNORECASE).strip()

        return {
            "success": True,
            "url": clean_url,
            "platform": platform,
            "title": title or "",
            "description": description or "",
            "image": image or "",
            "author": author or ""
        }
    except Exception as e:
        return {
            "success": False,
            "url": clean_url,
            "platform": platform,
            "title": "",
            "description": "",
            "image": "",
            "error": str(e)
        }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("src.api.main:app", host="0.0.0.0", port=8000, reload=True)
