import os
import secrets

from fastapi import HTTPException

from helpers.data_access import remove_photos, select_old_photos


def check_cleanup_key(key):
    cleanup_key = os.getenv("CLEANUP_KEY")
    if not cleanup_key:
        raise HTTPException(503, "CLEANUP_KEY is not set on the server")
    if not secrets.compare_digest(key.encode(), cleanup_key.encode()):
        raise HTTPException(401, "Wrong cleanup key")


def cleanup_photos():
    paths = select_old_photos()
    if not paths:
        return 0

    removed = remove_photos(paths)
    if len(removed) < len(paths):
        raise RuntimeError(f"Deleted {len(removed)} of {len(paths)} photos")
    return len(removed)
