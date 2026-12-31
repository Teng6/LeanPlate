import json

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


def ask_gemini(input, prompt, schema, tools=(), functions=None):
    last_error = None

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
            interaction = client.interactions.create(input=input, **settings)

            for _ in range(3):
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

                interaction = client.interactions.create(
                    input=results,
                    previous_interaction_id=interaction.id, 
                    **settings,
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

    print(ask_gemini("can you do tool calling? if so, find me the nutritional value of nescafe coffee stick", "Say hi back.", Reply))