import json
import time

from dotenv import load_dotenv
from google import genai
from google.genai import types

from redact import redact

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
]

REMINDER = "Now return the full list: every food in the photo, the text and the current list, except foods I did not eat or asked to remove."


def ask_gemini(input, prompt, schema, tools=(), functions=None, seconds=20):
    last_error = None
    deadline = time.monotonic() + 60  # seconds, for all models together

    def create(**kwargs):
        seconds_left = deadline - time.monotonic()
        if seconds_left <= 0:
            raise TimeoutError("Gemini took longer than 60 seconds in total")
        # shortcut: a reply that trickles in slowly can pass this limit, use a thread if that happens
        return client.interactions.create(timeout=min(seconds, seconds_left), **kwargs)

    for model in MODELS:
        try:
            settings = {
                "model": model,
                "system_instruction": prompt,
                "tools": list(tools),
                "response_format": {
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema.model_json_schema(),
                },
            }
            interaction = create(input=input, **settings)

            for searches_left in (2, 1, 0):
                calls = [
                    step
                    for step in (interaction.steps or []) 
                    if step.type == "function_call"
                ]
                if not calls:
                    break

                results = []
                for call in calls:
                    results.append({
                        "type": "function_result",
                        "name": call.name,
                        "call_id": call.id,
                        "result": [{
                            "type": "text",
                            "text": json.dumps(functions[call.name](**call.arguments)),
                        }],
                    })
                # Send the photo and text again, or the model answers only about the search.
                results.append({
                    "type": "user_input",
                    "content": [*input, {"type": "text", "text": REMINDER}],
                })

                if not searches_left:
                    settings["tools"] = []  # the model must answer now

                interaction = create(
                    input=results,
                    previous_interaction_id=interaction.id, 
                    **settings,
                )

            return schema.model_validate_json(interaction.output_text)  # type: ignore
        except Exception as e:
            print(model, type(e).__name__, redact(e))
            last_error = e
            if time.monotonic() >= deadline:
                break

    raise last_error  # type: ignore


if __name__ == "__main__":
    from pydantic import BaseModel

    class Reply(BaseModel):
        text: str

    print(ask_gemini("can you do tool calling? if so, find me the nutritional value of nescafe coffee stick", "Say hi back.", Reply))