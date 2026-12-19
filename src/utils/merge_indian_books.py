"""
Extract, clean, and merge English-language Indian books & authors from
data/sources/best_books_ever.csv into data/books_cleaned.csv and data/chroma_db.

Usage:
    ./venv/bin/python src/utils/merge_indian_books.py --dry-run
    ./venv/bin/python src/utils/merge_indian_books.py
"""

import argparse
import ast
import os
import re
import sys
from typing import Optional

import pandas as pd

sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from src.utils.sync_recent_books import (
    CHROMA_DIR,
    COLLECTION_NAME,
    CSV_PATH,
    build_combined_text,
    normalize_key,
    upsert_into_chromadb,
)

SOURCE_CSV = "data/sources/best_books_ever.csv"

INDIAN_AUTHORS = [
    "Chetan Bhagat", "Amish Tripathi", "Ruskin Bond", "Sudha Murty", "R.K. Narayan",
    "Arundhati Roy", "Jhumpa Lahiri", "Vikram Seth", "Salman Rushdie", "Amitav Ghosh",
    "Chitra Banerjee Divakaruni", "Devdutt Pattanaik", "Ravinder Singh", "Preeti Shenoy",
    "Durjoy Datta", "Ashwin Sanghi", "Shashi Tharoor", "Anita Desai", "Kiran Desai",
    "Aravind Adiga", "Rohinton Mistry", "Khushwant Singh", "Rabindranath Tagore",
    "Premchand", "Munshi Premchand", "Kavita Kane", "Anuja Chauhan", "Savi Sharma",
    "A.P.J. Abdul Kalam", "Gaur Gopal Das", "Jay Shetty", "Ankur Warikoo",
    "Vikram Chandra", "Perumal Murugan", "Kalki", "Satyajit Ray", "Rujuta Diwekar",
    "Twinkle Khanna", "Mulk Raj Anand", "Raja Rao", "Bibhutibhushan Bandyopadhyay",
    "Sarat Chandra Chattopadhyay", "Bankim Chandra Chatterjee", "Mahasweta Devi",
    "U.R. Ananthamurthy", "Girish Karnad", "Ramachandra Guha", "William Dalrymple",
    "Jiddu Krishnamurti", "C. Rajagopalachari", "Bapsi Sidhwa", "Manu S. Pillai",
    "Gurcharan Das", "Pavan K. Varma", "Shobhaa De", "Meena Kandasamy",
    "Jerry Pinto", "Jeet Thayil", "Pankaj Mishra", "Tishani Doshi",
]


def _is_clean_english_text(text: str, min_ascii_ratio: float = 0.85) -> bool:
    s = str(text or "").strip()
    if not s or not re.search(r"[A-Za-z]", s):
        return False
    ascii_chars = sum(1 for ch in s if ord(ch) < 128)
    return (ascii_chars / len(s)) >= min_ascii_ratio


def _parse_genres(raw_genres) -> str:
    s = str(raw_genres or "").strip()
    if s.startswith("[") and s.endswith("]"):
        try:
            items = ast.literal_eval(s)
            if isinstance(items, list):
                cleaned = [str(x).strip() for x in items if str(x).strip()]
                return ", ".join(cleaned[:5])
        except Exception:
            pass
    parts = [p.strip() for p in s.split(",") if p.strip()]
    return ", ".join(parts[:5])


def _parse_year(first_pub, pub_date) -> int:
    for val in (first_pub, pub_date):
        m = re.search(r"\b(1[89]\d{2}|20[0-2]\d)\b", str(val or ""))
        if m:
            yr = int(m.group(1))
            if 1800 <= yr <= 2026:
                return yr
    return 2000


def _parse_pages(raw_pages) -> Optional[int]:
    m = re.search(r"\d+", str(raw_pages or ""))
    if not m:
        return None
    p = int(m.group(0))
    return p if 10 <= p <= 5000 else None


def _clean_authors(raw_author: str) -> str:
    cleaned = re.sub(r"\s*\(Goodreads Author\)", "", str(raw_author or ""), flags=re.IGNORECASE)
    parts = [p.strip() for p in cleaned.split(",") if p.strip()]
    return ", ".join(parts)


def merge_indian_books(dry_run: bool = False) -> int:
    if not os.path.exists(CSV_PATH):
        raise FileNotFoundError(f"Missing {CSV_PATH}")
    if not os.path.exists(SOURCE_CSV):
        raise FileNotFoundError(f"Missing {SOURCE_CSV}")

    existing_df = pd.read_csv(CSV_PATH, low_memory=False)
    existing_titles = {str(t).strip().lower() for t in existing_df["title"].dropna()}
    seen_keys = {
        normalize_key(row["title"], row["authors"])
        for _, row in existing_df[["title", "authors"]].iterrows()
    }
    next_id = int(existing_df["book_id"].max()) + 1

    bbe = pd.read_csv(SOURCE_CSV, low_memory=False)

    author_pat = r"\b(?:" + "|".join([re.escape(a) for a in INDIAN_AUTHORS]) + r")\b"
    setting_pat = (
        r"\b(?:India|Delhi|New Delhi|Mumbai|Bombay|Kolkata|Calcutta|Chennai|"
        r"Bangalore|Bengaluru|Jaipur|Varanasi|Kerala|Punjab|Rajasthan|Kashmir|Hyderabad|Lucknow|Pune)\b"
    )

    is_indian_author = bbe["author"].fillna("").str.contains(author_pat, case=False, regex=True)
    is_indian_context = (
        bbe["genres"].fillna("").str.contains(r"\b(?:India|Indian Literature)\b", case=False, regex=True)
        | bbe["setting"].fillna("").str.contains(setting_pat, case=False, regex=True)
    )

    lang_ok = bbe["language"].fillna("English").astype(str).str.strip().str.lower().isin(["english", ""])
    cand = bbe[(is_indian_author | is_indian_context) & lang_ok].copy()

    if "numRatings" in cand.columns:
        cand["_rc"] = pd.to_numeric(cand["numRatings"], errors="coerce").fillna(0)
        cand = cand.sort_values(by="_rc", ascending=False)

    collected = []
    for _, row in cand.iterrows():
        title = str(row.get("title") or "").strip()
        authors = _clean_authors(row.get("author"))
        desc = re.sub(r"\s+", " ", str(row.get("description") or "")).strip()
        cover = str(row.get("coverImg") or "").strip()
        genres = _parse_genres(row.get("genres"))

        if not title or not authors or len(desc) < 50 or not cover.startswith("http") or not genres:
            continue
        if not _is_clean_english_text(title, min_ascii_ratio=0.9) or not _is_clean_english_text(desc, min_ascii_ratio=0.85):
            continue

        t_low = title.lower()
        key = normalize_key(title, authors)
        if t_low in existing_titles or not key[0] or key in seen_keys:
            continue

        existing_titles.add(t_low)
        seen_keys.add(key)

        avg_r = pd.to_numeric(row.get("rating"), errors="coerce")
        rc = pd.to_numeric(row.get("numRatings"), errors="coerce")
        item = {
            "book_id": next_id,
            "title": title,
            "authors": authors,
            "published_year": _parse_year(row.get("firstPublishDate"), row.get("publishDate")),
            "genres": genres,
            "average_rating": round(float(avg_r), 2) if pd.notna(avg_r) else 4.0,
            "ratings_count": int(float(rc)) if pd.notna(rc) else 0,
            "image_url": cover,
            "description": desc,
            "pages": _parse_pages(row.get("pages")),
        }
        item["combined_text"] = build_combined_text(item)
        next_id += 1
        collected.append(item)

    if not collected:
        print("No new clean English Indian books found to add.")
        return 0

    cols = list(existing_df.columns)
    new_df = pd.DataFrame(collected)
    for col in cols:
        if col not in new_df.columns:
            new_df[col] = None
    new_df = new_df[cols]

    print(f"Found {len(new_df)} clean English Indian books to merge from {SOURCE_CSV}.")
    print("Sample 10 titles:")
    for _, r in new_df.head(10).iterrows():
        print(f"  - {r['title']} | {r['authors']} | {r['published_year']} | pages={r['pages']} | ratings={r['ratings_count']}")

    if dry_run:
        print("\n[Dry Run] Skipping CSV write and ChromaDB upsert.")
        return len(new_df)

    updated_df = pd.concat([existing_df, new_df], ignore_index=True)
    if "pages" in updated_df.columns:
        updated_df["pages"] = pd.to_numeric(updated_df["pages"], errors="coerce").astype("Int64")
    updated_df.to_csv(CSV_PATH, index=False)
    print(f"Updated {CSV_PATH}: {len(existing_df)} -> {len(updated_df)} books.")

    print("Embedding and upserting new Indian books into ChromaDB...")
    total_vectors = upsert_into_chromadb(new_df)
    print(f"ChromaDB '{COLLECTION_NAME}' (at {CHROMA_DIR}) now holds {total_vectors} vectors.")
    return len(new_df)


def main():
    parser = argparse.ArgumentParser(description="Merge clean English Indian books from best_books_ever.csv")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    merge_indian_books(dry_run=args.dry_run)


if __name__ == "__main__":
    main()
