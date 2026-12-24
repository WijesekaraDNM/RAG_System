from google.genai import types
from .config import EMBED_MODEL, llm


def embed(text: str) -> str:
    result = llm.models.embed_content(
        model=EMBED_MODEL,
        contents=text,
        config=types.EmbedContentConfig(output_dimensionality=768),
    )
    return str(result.embeddings[0].values)