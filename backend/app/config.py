from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "WebMind AI"
    database_url: str = "sqlite:///./webmind.db"
    chroma_path: str = "./chroma"
    llm_provider: str = "groq"
    llm_model: str = "llama-3.3-70b-versatile"
    groq_api_key: str | None = None
    gemini_api_key: str | None = None
    embedding_provider: str = "fastembed"
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    cohere_api_key: str | None = None
    allowed_origins: str = "http://localhost:5173"
    demo_mode: bool = False
    request_timeout_seconds: float = 15
    max_page_bytes: int = 2_000_000
    chunk_size: int = 900
    chunk_overlap: int = 150
    rate_limit_per_minute: int = 30

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()

