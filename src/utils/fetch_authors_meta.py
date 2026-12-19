"""
Fetch real author portrait photos and short 1-2 sentence bios
from free Wikipedia REST API & Open Library Authors API,
and save to data/authors_meta.json.
"""

import json
import os
import re
import sys
import time
import urllib.parse
import pandas as pd
import requests

CSV_PATH = "data/books_cleaned.csv"
OUT_PATH = "data/authors_meta.json"
HEADERS = {"User-Agent": "ShelfKnows/1.0 (https://shelf-knows.vercel.app)"}


_NON_AUTHOR_ROLE_RE = re.compile(
    r"\((?:preface|introduction|intro|translator|trans\.?|foreword|afterword|editor|ed\.?|illustrator|illus\.?|narrator|adapted|contributor|with|cover|notes|commentary)\b",
    re.IGNORECASE,
)


def get_top_authors(limit=120):
    df = pd.read_csv(CSV_PATH).drop_duplicates(subset=["title"])
    df["_primary_author"] = df["authors"].fillna("").astype(str).str.split(",").str[0].str.strip()
    df_exp = df.assign(
        single_author=df["authors"].fillna("").astype(str).str.split(",")
    ).explode("single_author")
    df_exp["single_author"] = df_exp["single_author"].str.strip()
    df_exp["is_primary"] = (df_exp["single_author"] == df_exp["_primary_author"]).astype(int)
    df_exp = df_exp[
        (df_exp["single_author"] != "")
        & (df_exp["single_author"].str.lower() != "unknown author")
    ].drop_duplicates(subset=["title", "single_author"])

    df_exp["_rc"] = pd.to_numeric(df_exp["ratings_count"], errors="coerce").fillna(0.0)
    df_exp["_ar"] = pd.to_numeric(df_exp["average_rating"], errors="coerce").fillna(4.0)
    df_exp["_yr"] = pd.to_numeric(df_exp["published_year"], errors="coerce").fillna(0.0)

    grouped = df_exp.groupby("single_author", as_index=False).agg(
        book_count=("title", "count"),
        primary_count=("is_primary", "sum"),
        total_ratings=("_rc", "sum"),
        avg_rating=("_ar", "mean"),
        latest_year=("_yr", "max"),
    )
    grouped = grouped[
        grouped.apply(
            lambda r: bool(re.search(r"[A-Za-z]", str(r["single_author"])))
            and not _NON_AUTHOR_ROLE_RE.search(str(r["single_author"]))
            and (int(r["primary_count"]) >= 1 or int(r["book_count"]) >= 2),
            axis=1,
        )
    ]
    grouped["score"] = (
        grouped["total_ratings"]
        * grouped["avg_rating"]
        * grouped["latest_year"].apply(lambda y: 1.5 if y >= 2021 else 1.0)
    ) + grouped["book_count"]
    grouped = grouped.sort_values(by=["score", "book_count"], ascending=[False, False])
    return grouped["single_author"].head(limit).tolist()


def shorten_bio(text, max_chars=360):
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if not clean:
        return ""
    # Split on real sentence endings, ignoring initials like "J. K." or "Jr."
    sentences = re.split(
        r"(?<!\b[A-Z])(?<!\b[A-Z][a-z])(?<!\bJr)(?<!\bSr)(?<!\bDr)(?<!\bMr)(?<!\bMs)(?<=[.!?])\s+",
        clean,
    )
    bio = sentences[0]
    for s in sentences[1:3]:
        if len(bio) + 1 + len(s) <= max_chars:
            bio = f"{bio} {s}"
        else:
            break
    if len(bio) > max_chars:
        bio = bio[: max_chars - 3].rsplit(" ", 1)[0].rstrip(",;:") + "..."
    return bio


def _clean_author_name(name):
    return re.sub(r"\s*\([^)]*\)\s*", " ", str(name or "")).strip()


def _fetch_wikipedia_summary(page_title):
    slug = urllib.parse.quote(page_title.replace(" ", "_"))
    url = f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}"
    r = requests.get(url, headers=HEADERS, timeout=8)
    if r.status_code != 200:
        return None
    return r.json()


def fetch_wikipedia_author(name):
    clean_name = _clean_author_name(name)
    if not clean_name:
        return None, ""
    try:
        data = _fetch_wikipedia_summary(clean_name)
        if not data or data.get("type") == "disambiguation":
            # Fallback to Wikipedia search for disambiguated / parenthesized author names
            sr = requests.get(
                "https://en.wikipedia.org/w/api.php",
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": f'"{clean_name}" (author OR novelist OR writer)',
                    "format": "json",
                    "srlimit": 3,
                },
                headers=HEADERS,
                timeout=8,
            )
            if sr.status_code == 200:
                last_word = clean_name.lower().split()[-1]
                for item in (sr.json().get("query") or {}).get("search") or []:
                    cand_title = item.get("title", "")
                    if last_word in cand_title.lower():
                        cand_data = _fetch_wikipedia_summary(cand_title)
                        if cand_data and cand_data.get("type") != "disambiguation":
                            data = cand_data
                            break
        if not data or data.get("type") == "disambiguation":
            return None, ""
        photo = (data.get("thumbnail") or {}).get("source")
        bio = shorten_bio(data.get("extract", ""))
        return photo, bio
    except Exception:
        return None, ""


def fetch_openlibrary_photo(name):
    clean_name = _clean_author_name(name)
    if not clean_name:
        return None
    try:
        r = requests.get(
            "https://openlibrary.org/search/authors.json",
            params={"q": clean_name, "limit": 1},
            headers=HEADERS,
            timeout=8,
        )
        if r.status_code != 200:
            return None
        docs = r.json().get("docs") or []
        if docs and docs[0].get("key"):
            olid = docs[0]["key"]
            img_url = f"https://covers.openlibrary.org/a/olid/{olid}-M.jpg?default=false"
            head = requests.head(img_url, headers=HEADERS, timeout=5, allow_redirects=True)
            if head.status_code == 200:
                return img_url
    except Exception:
        pass
    return None


def main():
    existing = {}
    if os.path.exists(OUT_PATH):
        with open(OUT_PATH, "r", encoding="utf-8") as f:
            existing = json.load(f)

    import sys as _sys
    _sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
    from src.utils.merge_indian_books import INDIAN_AUTHORS
    from src.utils.sync_indian_books_ol import TARGET_INDIAN_AUTHORS

    top_authors = get_top_authors(limit=120)
    indian_targets = list(dict.fromkeys(INDIAN_AUTHORS + TARGET_INDIAN_AUTHORS))

    # Also include exact Indian author spellings present in books_cleaned.csv
    df_authors = pd.read_csv(CSV_PATH, usecols=["authors"]).dropna()
    all_csv_authors = {
        part.strip()
        for val in df_authors["authors"].astype(str)
        for part in val.split(",")
        if part.strip()
    }
    indian_lower = {a.lower() for a in indian_targets}
    matched_indian = [a for a in sorted(all_csv_authors) if a.lower() in indian_lower]

    authors = list(dict.fromkeys(top_authors + matched_indian + indian_targets))
    print(f"Fetching metadata for {len(authors)} authors (top 120 + Indian authors)...")

    refresh_all = "--refresh" in sys.argv
    for idx, name in enumerate(authors, 1):
        if not refresh_all and name in existing and existing[name].get("bio"):
            continue
        photo, bio = fetch_wikipedia_author(name)
        if not photo:
            photo = fetch_openlibrary_photo(name)
        existing[name] = {
            "photo_url": photo,
            "bio": bio,
        }
        print(f"[{idx}/{len(authors)}] {name} -> photo={'Yes' if photo else 'No'}, bio={'Yes' if bio else 'No'}")
        time.sleep(0.15)

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(existing, f, indent=2, ensure_ascii=False)
    print(f"\nSaved {len(existing)} authors to {OUT_PATH}!")


if __name__ == "__main__":
    main()