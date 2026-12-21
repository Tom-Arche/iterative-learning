"""Model connections for `ossa run` and `ossa score --grade`.

Claude models use the Anthropic SDK (pip install anthropic). Every other model
uses the OpenAI SDK (pip install openai) against any OpenAI-compatible endpoint:
OpenAI itself, or local servers such as Ollama or vLLM via --base-url.
"""

# Models that accept server-side refusal fallbacks and an effort setting.
_FALLBACK_MODELS = ("claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5")
_EFFORT_PREFIXES = ("claude-opus-5", "claude-fable-5", "claude-mythos-5", "claude-sonnet-5", "claude-haiku-5",
                    "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-sonnet-4-6")


class ModelError(RuntimeError):
    pass


class AnthropicModel:
    def __init__(self, model, effort="high"):
        try:
            import anthropic
        except ImportError:
            raise ModelError("Claude models need the Anthropic SDK: pip install anthropic")
        self.anthropic = anthropic
        self.client = anthropic.Anthropic()  # uses ANTHROPIC_API_KEY or an `ant auth login` sign-in
        self.model = model
        self.effort = effort if model.startswith(_EFFORT_PREFIXES) else None
        self.tokens_in = self.tokens_out = 0

    def chat(self, system, messages, max_tokens=16000):
        kwargs = {"model": self.model, "max_tokens": max_tokens, "messages": messages,
                  "system": [{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}]}
        if self.effort:
            kwargs["output_config"] = {"effort": self.effort}
        a = self.anthropic
        try:
            if self.model in _FALLBACK_MODELS:
                resp = self.client.beta.messages.create(**kwargs, betas=["server-side-fallback-2026-07-01"], fallbacks="default")
            else:
                resp = self.client.messages.create(**kwargs)
        except a.AuthenticationError:
            raise ModelError("Claude sign-in failed. Run `ant auth login` or set ANTHROPIC_API_KEY.")
        except a.NotFoundError:
            raise ModelError(f"Unknown Claude model: {self.model}")
        except a.RateLimitError:
            raise ModelError("Rate limited by the Claude API even after retries. Try again later.")
        except a.APIStatusError as e:
            raise ModelError(f"Claude API error {e.status_code}: {e.message}")
        except a.APIConnectionError:
            raise ModelError("Could not reach the Claude API. Check the network connection.")
        self.tokens_in += resp.usage.input_tokens
        self.tokens_out += resp.usage.output_tokens
        if resp.stop_reason == "refusal":
            return ""
        return "".join(b.text for b in resp.content if b.type == "text")


class OpenAICompatibleModel:
    def __init__(self, model, base_url=None):
        try:
            import openai
        except ImportError:
            raise ModelError("This model needs the OpenAI SDK: pip install openai")
        self.openai = openai
        kwargs = {"base_url": base_url} if base_url else {}
        if base_url and not __import__("os").environ.get("OPENAI_API_KEY"):
            kwargs["api_key"] = "not-needed"  # local servers such as Ollama ignore the key
        self.client = openai.OpenAI(**kwargs)
        self.model = model
        self.tokens_in = self.tokens_out = 0

    def chat(self, system, messages, max_tokens=16000):
        o = self.openai
        try:
            # No output limit is sent: OpenAI's newer models and local servers disagree on its name.
            resp = self.client.chat.completions.create(
                model=self.model, messages=[{"role": "system", "content": system}] + messages)
        except o.AuthenticationError:
            raise ModelError("Authentication failed. Set OPENAI_API_KEY (or the key your provider expects).")
        except o.NotFoundError:
            raise ModelError(f"Unknown model: {self.model}")
        except o.APIStatusError as e:
            raise ModelError(f"API error {e.status_code}: {e.message}")
        except o.APIConnectionError:
            raise ModelError("Could not reach the model endpoint. Check --base-url and the network connection.")
        if resp.usage:
            self.tokens_in += resp.usage.prompt_tokens or 0
            self.tokens_out += resp.usage.completion_tokens or 0
        return resp.choices[0].message.content or ""


def connect(model, provider="auto", base_url=None, effort="high"):
    if provider == "auto":
        provider = "anthropic" if model.startswith("claude") and not base_url else "openai"
    if provider == "anthropic":
        return AnthropicModel(model, effort)
    if provider == "openai":
        return OpenAICompatibleModel(model, base_url)
    raise ModelError(f"Unknown provider '{provider}'. Use anthropic or openai.")
