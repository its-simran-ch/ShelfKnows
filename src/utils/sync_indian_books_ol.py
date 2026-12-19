"""
Fetch popular & classic Indian books and authors from the free Open Library
Search & Works APIs, validate quality (English-clean, real synopsis >= 60 chars,
valid cover URL, genres, pages), deduplicate against data/books_cleaned.csv,
append new rows, and embed them into ChromaDB.

Usage:
    ./venv/bin/python src/utils/sync_indian_books_ol.py --dry-run
    ./venv/bin/python src/utils/sync_indian_books_ol.py
"""

import argparse
import os
import sys
import time
from typing import Dict, List

import pandas as pd
import requests

sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from src.utils.merge_indian_books import _is_clean_english_text
from src.utils.sync_recent_books import (
    CHROMA_DIR,
    COLLECTION_NAME,
    CSV_PATH,
    OPEN_LIBRARY_HEADERS,
    OPEN_LIBRARY_SEARCH_URL,
    build_combined_text,
    clean_description,
    normalize_genres,
    normalize_key,
    upsert_into_chromadb,
)

TARGET_INDIAN_AUTHORS = [
    "Ruskin Bond",
    "Sudha Murty",
    "Ankur Warikoo",
    "Gaur Gopal Das",
    "Devdutt Pattanaik",
    "Amish Tripathi",
    "Chetan Bhagat",
    "R.K. Narayan",
    "Rabindranath Tagore",
    "Munshi Premchand",
    "Ravinder Singh",
    "Preeti Shenoy",
    "Ashwin Sanghi",
    "Kavita Kane",
    "Shashi Tharoor",
    "Vikram Seth",
    "Jhumpa Lahiri",
    "Chitra Banerjee Divakaruni",
    "Durjoy Datta",
    "A.P.J. Abdul Kalam",
    "Savi Sharma",
    "Anuja Chauhan",
    "Manu S. Pillai",
    "Vikram Chandra",
    "Arundhati Roy",
]


def fetch_books_for_author(author_name: str, per_author: int = 6) -> List[Dict]:
    """Fetch top English works for an Indian author from Open Library."""
    params = {
        "author": author_name,
        "language": "eng",
        "sort": "rating",
        "limit": per_author * 4,
        "fields": "key,title,author_name,first_publish_year,cover_i,subject,ratings_average,ratings_count,number_of_pages_median",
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
        if len(results) >= per_author:
            break

        work_key = doc.get("key")
        title = str(doc.get("title") or "").strip()
        author_names = [a.strip() for a in (doc.get("author_name") or []) if a and a.strip()]
        cover_id = doc.get("cover_i")
        if not work_key or not title or not author_names or not cover_id:
            continue
        if not _is_clean_english_text(title, min_ascii_ratio=0.9):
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
        if len(desc) < 60 or not _is_clean_english_text(desc, min_ascii_ratio=0.85):
            continue

        subjects = list(work_data.get("subjects") or []) + list(doc.get("subject") or [])
        genres = normalize_genres(subjects) or "Indian Literature, Fiction"

        avg_rating = doc.get("ratings_average")
        ratings_count = doc.get("ratings_count")
        pages_val = doc.get("number_of_pages_median")
        pub_year = doc.get("first_publish_year") or 2015

        results.append({
            "title": title,
            "authors": ", ".join(author_names[:2]),
            "published_year": int(pub_year) if str(pub_year).isdigit() else 2015,
            "genres": genres,
            "average_rating": round(float(avg_rating), 2) if avg_rating else 4.15,
            "ratings_count": int(ratings_count) if ratings_count else 300,
            "image_url": f"https://covers.openlibrary.org/b/id/{cover_id}-L.jpg",
            "description": desc,
            "pages": int(pages_val) if pages_val and 10 <= int(pages_val) <= 5000 else None,
        })
        time.sleep(0.08)

    return results


def sync_indian_books_ol(per_author: int = 6, dry_run: bool = False) -> int:
    if not os.path.exists(CSV_PATH):
        raise FileNotFoundError(f"Dataset not found at {CSV_PATH}")

    existing_df = pd.read_csv(CSV_PATH, low_memory=False)
    existing_titles = {str(t).strip().lower() for t in existing_df["title"].dropna()}
    seen_keys = {
        normalize_key(row["title"], row["authors"])
        for _, row in existing_df[["title", "authors"]].iterrows()
    }
    next_id = int(existing_df["book_id"].max()) + 1

    collected: List[Dict] = []
    for author in TARGET_INDIAN_AUTHORS:
        print(f"  • Fetching Open Library books for: {author}...")
        candidates = fetch_books_for_author(author, per_author=per_author)
        added_here = 0
        for item in candidates:
            t_low = item["title"].strip().lower()
            key = normalize_key(item["title"], item["authors"])
            if not t_low or t_low in existing_titles or key in seen_keys:
                continue
            existing_titles.add(t_low)
            seen_keys.add(key)
            item["book_id"] = next_id
            item["combined_text"] = build_combined_text(item)
            next_id += 1
            collected.append(item)
            added_here += 1
        print(f"    -> Added {added_here} unique books")

    if not collected:
        print("No new unique Indian books found on Open Library.")
        return 0

    cols = list(existing_df.columns)
    new_df = pd.DataFrame(collected)
    for col in cols:
        if col not in new_df.columns:
            new_df[col] = None
    new_df = new_df[cols]

    print(f"\nFound {len(new_df)} new clean Indian books from Open Library.")
    if dry_run:
        for _, r in new_df.head(15).iterrows():
            print(f"  - {r['title']} | {r['authors']} | {r['published_year']} | pages={r['pages']}")
        print("\n[Dry Run] Skipping CSV write and ChromaDB upsert.")
        return len(new_df)

    updated_df = pd.concat([existing_df, new_df], ignore_index=True)
    if "pages" in updated_df.columns:
        updated_df["pages"] = pd.to_numeric(updated_df["pages"], errors="coerce").astype("Int64")
    updated_df.to_csv(CSV_PATH, index=False)
    print(f"Updated {CSV_PATH}: {len(existing_df)} -> {len(updated_df)} books.")

    print("Embedding and upserting new Open Library Indian books into ChromaDB...")
    total_vectors = upsert_into_chromadb(new_df)
    print(f"ChromaDB '{COLLECTION_NAME}' (at {CHROMA_DIR}) now holds {total_vectors} vectors.")
    return len(new_df)


def main():
    parser = argparse.ArgumentParser(description="Fetch Indian books & authors from Open Library")
    parser.add_argument("--per-author", type=int, default=6)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    sync_indian_books_ol(per_author=args.per_author, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
