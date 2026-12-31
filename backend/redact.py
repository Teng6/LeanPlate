import os

SECRETS = (
    "SUPABASE_SECRET_KEY",
    "GEMINI_API_KEY",
    "USDA_API_KEY",
    "TAVILY_API_KEY",
    "DEMO_PASSCODE",
    "CLEANUP_KEY",
)


def redact(value):
    """Text that is safe to print: no keys, ASCII only so print cannot crash."""
    text = str(value)

    for name in SECRETS:
        key = os.getenv(name, "").strip()
        if key:
            # errors can show a key as it is, or escaped like '...' or b'...'
            for shown in (key, ascii(key)[1:-1], ascii(key.encode())[2:-1]):
                text = text.replace(shown, "[redacted]")

    return text.encode("ascii", "backslashreplace").decode()
