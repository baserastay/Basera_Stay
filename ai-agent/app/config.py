"""Settings from .env (see .env.example)."""
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    database_url: str
    site_api_url: str = "http://127.0.0.1:5050"
    site_url: str = "https://baserastay.in"
    llm_api_key: str = ""
    openai_api_key: str = ""  # older name of llm_api_key
    llm_provider: str = ""
    llm_model: str = ""
    llm_base_url: str = ""
    llm_price_in: float | None = None
    llm_price_out: float | None = None
    embed_api_key: str = ""
    embed_model: str = "text-embedding-3-small"
    embed_base_url: str = "https://api.openai.com/v1"
    rerank_model: str = ""
    wa_phone_number_id: str = ""
    wa_access_token: str = ""
    wa_app_secret: str = ""
    wa_verify_token: str = ""
    wa_graph_version: str = "v26.0"
    wa_graph_url: str = "https://graph.facebook.com"
    wa_template: str = ""
    wa_template_lang: str = "en"
    allowed_origins: str = "https://baserastay.in,http://localhost:3000"
    sync_secret: str = ""
    cookie_secure: bool = True
    quote_minutes: int = 60
    hold_minutes: int = 120
    retention_days: int = 90

    @field_validator("llm_price_in", "llm_price_out", mode="before")
    @classmethod
    def _empty(cls, v):
        return None if v == "" else v

    @property
    def wa_on(self) -> bool:
        # all four or nothing: without the app secret incoming messages cannot be checked
        return all([self.wa_phone_number_id, self.wa_access_token, self.wa_app_secret, self.wa_verify_token])


settings = Settings()
