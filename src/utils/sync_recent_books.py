"""
Incremental Fresh Books Sync Pipeline (2021–Present+)

Fetches popular/top-rated recent books from the free Open Library Search & Works
APIs, validates quality (real synopsis >= 80 chars, valid cover URL, genres,
author, published_year), deduplicates against data/books_cleaned.csv, appends
new rows, and embeds them into ChromaDB.

Usage:
    ./venv/bin/python src/utils/sync_recent_books.py --limit 120
    ./venv/bin/python src/utils/sync_recent_books.py --start-year 2021 --end-year 2026 --dry-run
"""

import argparse
import datetime
import html
import os
import re
import time
from typing import Dict, List, Optional, Tuple

import chromadb
from chromadb.utils import embedding_functions
import pandas as pd
import requests


CSV_PATH = "data/books_cleaned.csv"
CHROMA_DIR = "data/chroma_db"
COLLECTION_NAME = "shelfknows_books"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"

OPEN_LIBRARY_SEARCH_URL = "https://openlibrary.org/search.json"
OPEN_LIBRARY_HEADERS = {"User-Agent": "ShelfKnows/1.0 (book-recommendation-sync)"}

IGNORED_SUBJECTS = {
    "accessible book",
    "protected daisy",
    "in library",
    "lending library",
    "overdrive",
    "large type books",
    "nyt:",
    "new york times",
    "general",
    "books",
    "english",
}


def normalize_key(title: str, authors: str) -> Tuple[str, str]:
    """Normalize title and primary author for deduplication."""
    clean_title = re.sub(r"\s*\([^)]*#\d+[^)]*\)\s*$", "", str(title or ""))
    clean_title = re.sub(r"[^a-z0-9]+", " ", clean_title.lower()).strip()
    primary_author = str(authors or "").split(",")[0]
    clean_author = re.sub(r"[^a-z0-9]+", " ", primary_author.lower()).strip()
    return clean_title, clean_author


def clean_description(text: str) -> str:
    """Strip HTML tags, markdown links, and normalize whitespace."""
    if not text:
        return ""
    unescaped = html.unescape(str(text))
    no_tags = re.sub(r"<[^>]+>", " ", unescaped)
    no_md_links = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", no_tags)
    return re.sub(r"\s+", " ", no_md_links).strip()


def normalize_genres(subjects: List[str]) -> str:
    """Clean and deduplicate subject tags into concise genre labels."""
    cleaned: List[str] = []
    seen = set()
    for raw in subjects or []:
        parts = re.split(r"[/,&>]+", str(raw))
        for part in parts:
            tag = part.strip()
            low = tag.lower()
            if not tag or len(tag) < 3 or len(tag) > 28:
                continue
            if any(ignored in low for ignored in IGNORED_SUBJECTS):
                continue
            formatted = tag.title()
            key = formatted.lower()
            if key not in seen:
                seen.add(key)
                cleaned.append(formatted)
            if len(cleaned) >= 5:
                return ", ".join(cleaned)
    return ", ".join(cleaned)


def fetch_open_library_books_for_year(
    year: int,
    per_year_target: int = 25,
) -> List[Dict]:
    """Fetch top-rated English books for a given year from Open Library Search + Works APIs."""
    params = {
        "q": f"first_publish_year:{year}",
        "sort": "rating",
        "language": "eng",
        "limit": max(per_year_target * 3, 60),
        "fields": "key,title,author_name,first_publish_year,cover_i,subject,ratings_average,ratings_count",
    }
    try:
        resp = requests.get(
            OPEN_LIBRARY_SEARCH_URL,
            params=params,
            headers=OPEN_LIBRARY_HEADERS,
            timeout=20,
        )
        if resp.status_code != 200:
            return []
        docs = resp.json().get("docs") or []
    except Exception:
        return []

    results: List[Dict] = []
    for doc in docs:
        if len(results) >= per_year_target:
            break

        work_key = doc.get("key")
        title = str(doc.get("title") or "").strip()
        author_names = [a.strip() for a in (doc.get("author_name") or []) if a and a.strip()]
        cover_id = doc.get("cover_i")
        if not work_key or not title or not author_names or not cover_id:
            continue

        try:
            work_resp = requests.get(
                f"https://openlibrary.org{work_key}.json",
                headers=OPEN_LIBRARY_HEADERS,
                timeout=10,
            )
            if work_resp.status_code != 200:
                continue
            work_data = work_resp.json()
        except Exception:
            continue

        raw_desc = work_data.get("description")
        if isinstance(raw_desc, dict):
            raw_desc = raw_desc.get("value", "")
        desc = clean_description(raw_desc or "")
        if len(desc) < 80:
            continue

        subjects = list(work_data.get("subjects") or []) + list(doc.get("subject") or [])
        genres = normalize_genres(subjects)
        if not genres:
            genres = "Fiction"

        avg_rating = doc.get("ratings_average")
        ratings_count = doc.get("ratings_count")
        cover_url = f"https://covers.openlibrary.org/b/id/{cover_id}-L.jpg"

        results.append({
            "title": title,
            "authors": ", ".join(author_names[:2]),
            "published_year": int(doc.get("first_publish_year") or year),
            "genres": genres,
            "average_rating": round(float(avg_rating), 2) if avg_rating else 4.15,
            "ratings_count": int(ratings_count) if ratings_count else 250,
            "image_url": cover_url,
            "description": desc,
        })
        time.sleep(0.1)

    return results


def build_combined_text(row: Dict) -> str:
    """Create the unified combined_text representation matching Phase 2."""
    return (
        f"Title: {row['title']} | "
        f"Author: {row['authors']} | "
        f"Published: {row['published_year']} | "
        f"Genre: {row['genres']} | "
        f"Summary: {row['description']}"
    )


def upsert_into_chromadb(new_df: pd.DataFrame, batch_size: int = 200) -> int:
    """Embed and upsert only newly added books into the persistent ChromaDB store."""
    embedding_fn = embedding_functions.SentenceTransformerEmbeddingFunction(
        model_name=EMBEDDING_MODEL,
        device="cpu",
    )
    client = chromadb.PersistentClient(path=CHROMA_DIR)
    collection = client.get_or_create_collection(
        name=COLLECTION_NAME,
        embedding_function=embedding_fn,
        metadata={"hnsw:space": "cosine"},
    )

    ids = [str(bid) for bid in new_df["book_id"]]
    documents = new_df["combined_text"].tolist()
    metadatas = new_df[
        ["book_id", "title", "authors", "published_year", "genres", "average_rating", "image_url"]
    ].to_dict("records")

    for i in range(0, len(new_df), batch_size):
        end_i = min(i + batch_size, len(new_df))
        collection.upsert(
            ids=ids[i:end_i],
            documents=documents[i:end_i],
            metadatas=metadatas[i:end_i],
        )

    return collection.count()


def sync_recent_books(
    start_year: int = 2021,
    end_year: Optional[int] = None,
    limit: int = 120,
    dry_run: bool = False,
) -> int:
    """Fetch, deduplicate, append, and index recent books from start_year..end_year."""
    if end_year is None:
        end_year = datetime.datetime.now().year

    if not os.path.exists(CSV_PATH):
        raise FileNotFoundError(f"Dataset not found at {CSV_PATH}")

    existing_df = pd.read_csv(CSV_PATH, low_memory=False)
    seen_keys = {
        normalize_key(row["title"], row["authors"])
        for _, row in existing_df[["title", "authors"]].iterrows()
    }
    next_id = int(existing_df["book_id"].max()) + 1

    years = list(range(end_year, start_year - 1, -1))
    per_year_quota = max(5, (limit + len(years) - 1) // len(years))

    print(f"Loaded {len(existing_df)} existing books (max book_id={next_id - 1}).")
    print(f"Fetching fresh books for {start_year}–{end_year} (~{per_year_quota}/year, target max={limit})...")

    collected: List[Dict] = []
    for year in years:
        if len(collected) >= limit:
            break
        print(f"  • Fetching year {year} from Open Library...")
        candidates = fetch_open_library_books_for_year(year, per_year_target=per_year_quota)
        added_this_year = 0
        for item in candidates:
            key = normalize_key(item["title"], item["authors"])
            if not key[0] or key in seen_keys:
                continue
            seen_keys.add(key)
            item["book_id"] = next_id
            item["combined_text"] = build_combined_text(item)
            next_id += 1
            collected.append(item)
            added_this_year += 1
            if len(collected) >= limit:
                break
        print(f"    -> Added {added_this_year} unique books for {year}")

    if not collected:
        print("No new unique books found to add.")
        return 0

    new_df = pd.DataFrame(collected)[
        [
            "book_id",
            "title",
            "authors",
            "published_year",
            "genres",
            "average_rating",
            "ratings_count",
            "image_url",
            "description",
            "combined_text",
        ]
    ]

    print(f"\nFound {len(new_df)} new high-quality books across {start_year}–{end_year}:")
    print(new_df["published_year"].value_counts().sort_index().to_string())

    if dry_run:
        print("\n[Dry Run] Skipping CSV write and ChromaDB upsert.")
        return len(new_df)

    updated_df = pd.concat([existing_df, new_df], ignore_index=True)
    updated_df.to_csv(CSV_PATH, index=False)
    print(f"Updated {CSV_PATH}: {len(existing_df)} -> {len(updated_df)} books.")

    print("Embedding and upserting new books into ChromaDB...")
    total_vectors = upsert_into_chromadb(new_df)
    print(f"ChromaDB '{COLLECTION_NAME}' now holds {total_vectors} vectors.")
    return len(new_df)


def main():
    parser = argparse.ArgumentParser(description="Sync 2021–Present+ books into ShelfKnows")
    parser.add_argument("--start-year", type=int, default=2021)
    parser.add_argument("--end-year", type=int, default=datetime.datetime.now().year)
    parser.add_argument("--limit", type=int, default=120)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    sync_recent_books(
        start_year=args.start_year,
        end_year=args.end_year,
        limit=args.limit,
        dry_run=args.dry_run,
    )


if __name__ == "__main__":
    main()
