"""Central, typed configuration loaded from the environment.

Every secret and tunable lives in ``.env`` (never committed). This module is the
single source of truth — no other module should read ``os.environ`` directly.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_JWT_SECRET = "dev-only-change-me-not-for-production"


def normalize_database_url(url: str) -> str:
    """Return a SQLAlchemy URL that uses the installed psycopg v3 driver.

    Supabase's dashboard hands out ``postgresql://...`` (psycopg2-style).
    SQLAlchemy would look for psycopg2, which this project does not install,
    so rewrite the scheme to ``postgresql+psycopg://``. Supabase also requires
    TLS; append ``sslmode=require`` when the dashboard URL omits it.
    """
    value = url.strip()
    if value.startswith("postgres://"):
        value = "postgresql+psycopg://" + value[len("postgres://") :]
    elif value.startswith("postgresql://"):
        value = "postgresql+psycopg://" + value[len("postgresql://") :]

    is_supabase = "supabase.com" in value or "supabase.co" in value
    if value.startswith("postgresql") and is_supabase and "sslmode=" not in value:
        separator = "&" if "?" in value else "?"
        value = f"{value}{separator}sslmode=require"
    return value


class Settings(BaseSettings):
    """Application settings, populated from environment variables / ``.env``."""

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ── Runtime environment ──────────────────────────────────
    # ``development`` keeps the local demo defaults. ``production`` enables
    # fail-closed checks for authentication and signing secrets.
    app_env: str = Field(
        default="development",
        description="Runtime environment: development, test, or production.",
    )

    # ── LLM providers ─────────────────────────────────────────
    # Claude is the interview model. Other providers are explicit fallbacks,
    # used only when Anthropic is unavailable or rate-limited.
    anthropic_api_key: str = Field(
        default="", description="Anthropic API key (primary interview model)"
    )
    # Backwards-compatible alias: older local .env files used CLAUDE_API_KEY.
    claude_api_key: str = Field(
        default="", description="Legacy alias for ANTHROPIC_API_KEY"
    )
    anthropic_model: str = "claude-sonnet-4-20250514"
    anthropic_fast_model: str = "claude-3-5-haiku-latest"
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-flash-latest"
    mistral_api_key: str = ""
    mistral_model: str = "mistral-small-latest"
    llm_provider_order: str = "anthropic,groq,gemini,mistral"
    llm_timeout_seconds: float = Field(default=60.0, gt=0)

    # ── Voice (speech-to-text for answers) ────────────────────
    # Voice is an input layer only: it turns audio into the same text answer
    # the interview engine already scores. ``auto`` prefers streaming, then a
    # server provider, then the browser Web Speech API. ``browser`` skips the
    # server entirely; ``server`` forces a server provider (and still allows
    # streaming, which is the lowest-latency server path).
    voice_stt_mode: str = Field(default="auto", pattern="^(auto|browser|server)$")
    voice_max_seconds: int = Field(default=120, ge=5, le=600)
    voice_max_bytes: int = Field(default=5 * 1024 * 1024, ge=1024)
    voice_provider_order: str = "groq,openai,deepgram"
    voice_timeout_seconds: float = Field(default=60.0, gt=0)
    # Reuse the existing GROQ key for Whisper; OpenAI/Deepgram are optional.
    groq_transcribe_model: str = "whisper-large-v3-turbo"
    openai_api_key: str = ""
    openai_transcribe_model: str = "gpt-4o-mini-transcribe"
    deepgram_api_key: str = ""
    deepgram_transcribe_model: str = "nova-3"

    # ── Live streaming speech-to-text (Stage 1) ───────────────
    # The browser streams mono PCM16 over a short-lived ticket-protected
    # WebSocket; the backend relays it to the provider. Disabled by default so
    # existing deployments keep the push-to-talk upload path until QA is done.
    voice_stream_enabled: bool = False
    voice_stream_provider: str = Field(
        default="deepgram", pattern="^(deepgram)$"
    )
    voice_stream_sample_rate: int = Field(default=16000, ge=8000, le=48000)
    voice_stream_max_seconds: int = Field(default=120, ge=1, le=600)
    voice_stream_max_frame_bytes: int = Field(
        default=32 * 1024, ge=320, le=1_000_000
    )
    voice_stream_idle_timeout_seconds: float = Field(default=20.0, gt=0)
    voice_stream_finalize_timeout_seconds: float = Field(default=2.0, gt=0)
    # Hard cap on simultaneous voice sockets per worker. 0 means unlimited.
    voice_stream_max_concurrent: int = Field(default=50, ge=0)
    # The socket authenticates with its first message, never a query string.
    voice_stream_auth_timeout_seconds: float = Field(default=5.0, gt=0, le=30)
    voice_ticket_ttl_seconds: int = Field(default=30, ge=1, le=120)
    deepgram_stream_model: str = "nova-3"
    deepgram_stream_endpointing_ms: int = Field(default=300, ge=0, le=5000)
    deepgram_stream_utterance_end_ms: int = Field(default=1000, ge=0, le=5000)
    deepgram_stream_keepalive_seconds: float = Field(default=3.0, ge=1.0, le=10.0)

    # ── Backend selection ─────────────────────────────────────
    interview_backend: str = Field(default="local", pattern="^(local|n8n|api)$")

    # ── n8n ───────────────────────────────────────────────────
    n8n_base_url: str = ""
    n8n_setup_webhook_path: str = "interview-setup"
    n8n_turn_webhook_path: str = "interview-turn"
    n8n_session_webhook_path: str = "interview-session"
    n8n_notify_webhook_path: str = "interview-complete"
    n8n_timeout_seconds: float = Field(default=60.0, gt=0)

    # ── Interview rules (enforced in code, not just prompts) ──
    min_turns: int = Field(default=8, ge=1)
    max_turns: int = Field(default=10, ge=1)
    max_probes_per_competency: int = Field(default=3, ge=1)
    # Consecutive non-answers that end the interview with an inconclusive report.
    no_answer_limit: int = Field(default=3, ge=1)

    # ── Storage / app ─────────────────────────────────────────
    session_db_path: str = "data/interviews.sqlite"
    # LangGraph checkpoints: "sqlite" survives restarts, "memory" is for tests,
    # "postgres" stores them in Supabase alongside sessions/turns/reports.
    langgraph_checkpoint_backend: str = Field(
        default="sqlite", pattern="^(memory|sqlite|postgres)$"
    )
    langgraph_checkpoint_db: str = "data/checkpoints.sqlite"
    app_title: str = "Adaptive Interview Simulator"
    log_level: str = "INFO"

    # ── Observability (optional) ──────────────────────────────
    langsmith_tracing: bool = False
    langsmith_api_key: str = ""
    langsmith_project: str = "interview-simulator"
    langsmith_endpoint: str = ""
    langsmith_sample_rate: float = Field(default=1.0, ge=0.0, le=1.0)
    langsmith_user_salt: str = "interview-simulator"

    # ── HTTP API / auth / limits ──────────────────────────────
    # DATABASE_URL wins over SESSION_DB_PATH. Postgres example:
    # postgresql+psycopg://user:pass@host:5432/interviews
    database_url: str = ""
    api_base_url: str = "http://localhost:8000"
    api_token: str = Field(
        default="", description="Optional bearer token for the FastAPI backend"
    )
    api_timeout_seconds: float = Field(default=60.0, gt=0)
    jwt_secret: str = DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = Field(default=720, ge=1)
    auth_disabled: bool = Field(
        default=True,
        description="Local/demo default. Set AUTH_DISABLED=false in production.",
    )
    # ── Supabase Auth (optional; same project as DATABASE_URL) ──
    # When SUPABASE_AUTH_JWKS_URL is set, the API verifies Supabase-issued
    # access tokens instead of the local HS256 tokens. The anon key is public
    # and only used by the browser bundle; the backend never sends it.
    supabase_auth_url: str = ""
    supabase_auth_anon_key: str = ""
    supabase_auth_jwks_url: str = ""
    # Comma-separated emails that get the hiring-manager (admin) role when
    # Supabase Auth is enabled. Every other verified user is a candidate and
    # can only reach the session whose candidate_email matches their login.
    admin_emails: str = ""
    # Shared secret n8n sends in ``X-Service-Token`` to create invites. Leave
    # empty to disable the invite endpoint entirely.
    service_api_token: str = ""
    invite_expiry_days: int = Field(default=7, ge=1, le=90)
    # Public frontend origin, used to build invite and report links.
    frontend_base_url: str = "http://localhost:3000"
    rate_limit_per_minute: int = Field(default=30, ge=0)
    rate_limit_window_seconds: float = Field(default=60.0, gt=0)
    cors_origins: str = (
        "http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:8501,http://127.0.0.1:8501"
    )

    # ── Derived helpers ───────────────────────────────────────
    @model_validator(mode="after")
    def _check_turn_bounds(self) -> "Settings":
        if self.min_turns > self.max_turns:
            raise ValueError("MIN_TURNS cannot be greater than MAX_TURNS")
        return self

    @model_validator(mode="after")
    def _enforce_production_auth(self) -> "Settings":
        """Refuse to start with development auth defaults in production."""
        if not self.is_production:
            return self
        if self.auth_disabled:
            raise ValueError(
                "AUTH_DISABLED=true is not allowed when APP_ENV=production"
            )
        if (
            self.jwt_secret == DEFAULT_JWT_SECRET
            or len(self.jwt_secret.strip()) < 32
        ):
            raise ValueError(
                "JWT_SECRET must be set to a random value of at least 32 "
                "characters when APP_ENV=production"
            )
        return self

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() in {"production", "prod"}

    @property
    def anthropic_api_key_effective(self) -> str:
        """Anthropic key, accepting the legacy ``CLAUDE_API_KEY`` alias."""
        return (self.anthropic_api_key or self.claude_api_key).strip()

    def max_turns_for(self, competency_count: int) -> int:
        """Turn budget: the configured maximum, with room for every competency.

        ``MAX_TURNS`` is the requested budget; two slots per competency is the
        floor so a role with many competencies is not cut off half-assessed.
        """
        return max(self.max_turns, 2 * max(1, competency_count))

    @property
    def anthropic_model_effective(self) -> str:
        """Model to use for heavy calls, with an env-var-friendly fallback."""
        return self.anthropic_model or self.anthropic_fast_model

    @property
    def has_claude_key(self) -> bool:
        """True only when a real-looking Anthropic key is configured."""
        key = self.anthropic_api_key_effective
        return bool(key) and not key.startswith("sk-ant-xxx")

    @property
    def configured_llm_providers(self) -> tuple[str, ...]:
        """Return configured providers in the requested fallback order."""
        api_keys = {
            "groq": bool(self.groq_api_key.strip()),
            "gemini": bool(self.gemini_api_key.strip()),
            "mistral": bool(self.mistral_api_key.strip()),
            "anthropic": self.has_claude_key,
        }
        order = tuple(
            provider.strip().lower()
            for provider in self.llm_provider_order.split(",")
            if provider.strip()
        )
        unknown = set(order) - api_keys.keys()
        if unknown:
            raise ValueError(f"Unsupported LLM provider(s): {', '.join(sorted(unknown))}")
        return tuple(
            provider
            for provider in dict.fromkeys(order)
            if api_keys[provider]
        )

    @property
    def has_llm_key(self) -> bool:
        """True when at least one supported provider has a configured key."""
        return bool(self.configured_llm_providers)

    @property
    def configured_stt_providers(self) -> tuple[str, ...]:
        """Speech-to-text providers with a configured key, in fallback order."""
        api_keys = {
            "groq": bool(self.groq_api_key.strip()),
            "openai": bool(self.openai_api_key.strip()),
            "deepgram": bool(self.deepgram_api_key.strip()),
        }
        order = tuple(
            provider.strip().lower()
            for provider in self.voice_provider_order.split(",")
            if provider.strip()
        )
        unknown = set(order) - api_keys.keys()
        if unknown:
            raise ValueError(
                f"Unsupported STT provider(s): {', '.join(sorted(unknown))}"
            )
        return tuple(
            provider for provider in dict.fromkeys(order) if api_keys[provider]
        )

    @property
    def has_stt_provider(self) -> bool:
        """True when server-side transcription is available."""
        return bool(self.configured_stt_providers)

    @property
    def voice_stream_available(self) -> bool:
        """True when the live WebSocket relay has a usable provider key.

        Deliberately returns a boolean only; the key never leaves this module
        and is never included in health output.
        """
        if not self.voice_stream_enabled:
            return False
        if self.voice_stream_provider != "deepgram":
            return False
        return bool(self.deepgram_api_key.strip())

    def require_llm_key(self) -> None:
        """Raise a friendly error if no supported provider key is configured."""
        if not self.has_llm_key:
            raise RuntimeError(
                "No LLM provider API key is configured. Copy .env.example to .env "
                "and add ANTHROPIC_API_KEY (preferred), or a fallback key "
                "(GROQ_API_KEY, GEMINI_API_KEY, MISTRAL_API_KEY)."
            )

    @property
    def session_db(self) -> Path:
        path = Path(self.session_db_path)
        if not path.is_absolute():
            path = PROJECT_ROOT / path
        path.parent.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def checkpoint_db(self) -> Path:
        path = Path(self.langgraph_checkpoint_db)
        if not path.is_absolute():
            path = PROJECT_ROOT / path
        path.parent.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def database_url_effective(self) -> str:
        """Postgres when configured, otherwise the local SQLite session file."""
        raw = self.database_url.strip()
        if not raw:
            return f"sqlite:///{self.session_db}"
        return normalize_database_url(raw)

    @property
    def database_url_configured(self) -> bool:
        """True only when DATABASE_URL is set to something real.

        Template values from .env.example (``<ref>``, ``<password>``, ...) must
        not trigger a connection attempt or a misleading "postgres" status.
        """
        raw = self.database_url.strip()
        if not raw:
            return False
        placeholders = ("<ref>", "<password>", "<region>", "YOUR-", "[YOUR-")
        return not any(marker in raw for marker in placeholders)

    @property
    def postgres_dsn(self) -> str:
        """DSN for psycopg/PostgresSaver (they reject the ``+psycopg`` scheme)."""
        return self.database_url_effective.replace(
            "postgresql+psycopg://", "postgresql://", 1
        )

    @property
    def auth_enabled(self) -> bool:
        """True when Supabase Auth is configured (JWKS verification).

        Setting ``SUPABASE_AUTH_JWKS_URL`` switches the API from local
        ``AUTH_DISABLED`` behaviour to verified Supabase access tokens. This
        mirrors ``apifix-ai``: the backend never sees passwords and only
        checks the JWT signature against the project's public keys. Template
        values from ``.env.example`` must not switch authentication on.
        """
        url = self.supabase_auth_jwks_url.strip()
        if not url:
            return False
        placeholders = ("<ref>", "<project-ref>", "<region>", "YOUR-", "[YOUR-")
        return not any(marker in url for marker in placeholders)

    @property
    def auth_issuer(self) -> str:
        """Expected ``iss`` claim of Supabase Auth access tokens."""
        base = self.supabase_auth_url.strip().rstrip("/")
        if not base:
            # Derive https://<ref>.supabase.co from the JWKS URL when only
            # that value was configured.
            jwks = self.supabase_auth_jwks_url.strip()
            marker = "/auth/v1/"
            if marker in jwks:
                base = jwks.split(marker, 1)[0]
        return f"{base}/auth/v1"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def voice_ws_origin_list(self) -> list[str]:
        """Origins allowed to open the voice WebSocket.

        CORS does not protect WebSockets, so the handshake checks ``Origin``
        against the same allowlist plus the configured frontend origin.
        """
        origins = list(self.cors_origin_list)
        frontend = self.frontend_origin
        if frontend and frontend not in origins:
            origins.append(frontend)
        return origins

    @property
    def admin_email_set(self) -> set[str]:
        """Lower-cased emails that should be treated as hiring managers."""
        return {
            email.strip().lower()
            for email in self.admin_emails.split(",")
            if email.strip()
        }

    @property
    def invites_enabled(self) -> bool:
        """True when a service token is configured for the invite endpoint."""
        return bool(self.service_api_token.strip())

    @property
    def frontend_origin(self) -> str:
        return self.frontend_base_url.strip().rstrip("/") or "http://localhost:3000"

    @property
    def notify_webhook_url(self) -> str:
        """n8n completion webhook, or an empty string when n8n is not set up."""
        base = self.n8n_base_url.strip().rstrip("/")
        if not base:
            return ""
        return f"{base}/webhook/{self.n8n_notify_webhook_path.lstrip('/')}"

    @property
    def langsmith_enabled(self) -> bool:
        """True only when tracing is explicitly on and a key is present."""
        return bool(self.langsmith_tracing and self.langsmith_api_key.strip())

    def webhook_url(self, path: str) -> str:
        """Build a full production webhook URL for an n8n Cloud instance."""
        base = self.n8n_base_url.strip().rstrip("/")
        if not base:
            raise RuntimeError(
                "N8N_BASE_URL is not configured. Set it in .env, "
                "e.g. https://your-instance.app.n8n.cloud"
            )
        return f"{base}/webhook/{path.lstrip('/')}"

    @property
    def setup_webhook_url(self) -> str:
        return self.webhook_url(self.n8n_setup_webhook_path)

    @property
    def turn_webhook_url(self) -> str:
        return self.webhook_url(self.n8n_turn_webhook_path)

    @property
    def session_webhook_url(self) -> str:
        return self.webhook_url(self.n8n_session_webhook_path)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached ``Settings`` instance."""
    return Settings()


if __name__ == "__main__":  # tiny self-check: python -m app.core.config
    s = get_settings()
    print(f"providers    : {', '.join(s.configured_llm_providers) or 'MISSING'}")
    print(f"backend      : {s.interview_backend}")
    print(f"n8n base     : {s.n8n_base_url or 'MISSING'}")
    print(f"turns        : min={s.min_turns} max={s.max_turns}")
    print(f"session db   : {s.session_db}")
