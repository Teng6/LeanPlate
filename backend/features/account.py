from helpers.data_access import delete_user, remove_photos, select_unnamed_photos, select_user_photos


def delete_account(user_id):
    """Photos first: if a step fails, the login still works and the user can try again."""
    unnamed = select_unnamed_photos(user_id)
    if unnamed:
        remove_photos(unnamed)  # cleanup may have deleted some already, so the number can be lower

    while paths := select_user_photos(user_id):
        removed = remove_photos(paths)
        if len(removed) < len(paths):
            raise RuntimeError(f"Deleted {len(removed)} of {len(paths)} photos")

    delete_user(user_id)
