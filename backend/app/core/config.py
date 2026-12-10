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
    nvidia_api_key: str = ""
    nvidia_model: str = "openai/gpt-oss-20b"
    llm_provider_order: str = "anthropic,groq,gemini,mistral,nvidia"
    llm_timeout_seconds: float = Field(default=60.0, gt=0)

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
    jwt_secret: str = "dev-only-change-me-not-for-production"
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

    @property
    def anthropic_api_key_effective(self) -> str:
        """Anthropic key, accepting the legacy ``CLAUDE_API_KEY`` alias."""
        return (self.anthropic_api_key or self.claude_api_key).strip()

    def max_turns_for(self, competency_count: int) -> int:
        """Turn budget: at least two slots per competency.

        With five competencies the old fixed cap of ten forced some to be
        skipped; ``max(10, 2 * n)`` guarantees room for every competency plus
        at least one follow-up.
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
            "nvidia": bool(self.nvidia_api_key.strip()),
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

    def require_llm_key(self) -> None:
        """Raise a friendly error if no supported provider key is configured."""
        if not self.has_llm_key:
            raise RuntimeError(
                "No LLM provider API key is configured. Copy .env.example to .env "
                "and add at least one provider key (GROQ_API_KEY, GEMINI_API_KEY, "
                "MISTRAL_API_KEY, NVIDIA_API_KEY, or ANTHROPIC_API_KEY)."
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
