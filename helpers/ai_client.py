from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

client = genai.Client(
    http_options=types.HttpOptions(
        retry_options=types.HttpRetryOptions(attempts=1)
    )
)

MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-helium",
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3-flash-preview",
]


def ask_gemini(input, prompt, schema):
    last_error = None

    for model in MODELS:
        try:
            interaction = client.interactions.create(
                model=model,
                system_instruction=prompt,
                input=input,
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema.model_json_schema(),
                },
            )
            return schema.model_validate_json(interaction.output_text)  # type: ignore
        except Exception as e:
            print(model, e)
            last_error = e

    raise last_error  # type: ignore


if __name__ == "__main__":
    from pydantic import BaseModel

    class Reply(BaseModel):
        text: str

    print(ask_gemini("hello", "Say hi back.", Reply))