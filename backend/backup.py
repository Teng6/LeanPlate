"""Saves every table to backups/<time>/ as JSON and checks the row counts. Only reads. Run: python backup.py"""
import json
import os
from datetime import datetime
from pathlib import Path

import httpx
from dotenv import load_dotenv

PAGE = 1000  # Supabase gives at most 1000 rows per request

load_dotenv()
key = os.environ["SUPABASE_SECRET_KEY"]
client = httpx.Client(
    base_url=os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/",
    headers={"apikey": key, "Authorization": f"Bearer {key}"},
    timeout=30,
)


def get(path, **options):
    response = client.get(path, **options)
    response.raise_for_status()
    return response


def read_table(name, columns):
    """All rows, and how many the database says there are."""
    rows = []
    while True:
        page = get(
            name,
            params={"select": "*", "order": ",".join(columns), "limit": PAGE, "offset": len(rows)},
            headers={"Prefer": "count=exact"},
        )
        total = int(page.headers["content-range"].split("/")[1])
        rows += page.json()
        if len(rows) >= total or not page.json():
            return rows, total


def main():
    schema = get("").json()
    folder = Path(__file__).parent.parent / "backups" / datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    folder.mkdir(parents=True)
    (folder / "_schema.json").write_text(json.dumps(schema, indent=1), encoding="utf-8")
    for name, table in sorted(schema["definitions"].items()):
        # a stable order, so no row is skipped between pages
        keys = [c for c, info in table["properties"].items() if "<pk/>" in info.get("description", "")]
        rows, total = read_table(name, keys or list(table["properties"]))
        file = folder / f"{name}.json"
        file.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
        saved = len(json.loads(file.read_text(encoding="utf-8")))
        if saved != total:
            raise SystemExit(f"{name}: saved {saved} of {total} rows. Do not use this backup")
        print(f"{name}: {saved} of {total} rows")
    print("Backup is complete:", folder)


if __name__ == "__main__":
    main()
