import os

from dotenv import load_dotenv
load_dotenv()

from openai import AsyncOpenAI

from agents.models.openai_provider import OpenAIProvider

USE_DEEPSEEK = os.environ.get("USE_DEEPSEEK", "false").lower() == "true"

if USE_DEEPSEEK:
    _deepseek_client = AsyncOpenAI(
        base_url="https://api.deepseek.com/v1",
        api_key=os.environ.get("DEEPSEEK_API_KEY"),
    )
    _provider = OpenAIProvider(openai_client=_deepseek_client, use_responses=False)
    DEFAULT_MODEL = _provider.get_model("deepseek-chat")
else:
    DEFAULT_MODEL = "gpt-5.2"
