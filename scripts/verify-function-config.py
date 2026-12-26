"""Check the JWT policy of every local function before releasing.

Run on the CI Python 3.11+ interpreter. This never connects to a project.
"""
from pathlib import Path
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1] / "supabase"
# These routes handle access inside the function or serve public content.
# A new exception requires a deliberate change here as well as in config.toml.
HANDLER_AUTH = {
    "customer-activate", "customer-gc-login", "finance-control", "fx-refresh",
    "integration-webhook", "notification-dispatch", "notification-webhook",
    "payment-reconcile", "payment-webhook", "public-config", "public-health",
    "public-message", "public-pricing", "public-quote", "public-track",
    "staff-auth-verify", "system-health", "website-analytics",
}
REQUIRED_JWT = {"customer-self", "payment-checkout", "logistics-control-plane", "operations-v4"}


def check(config, sources):
    functions = config.get("functions", {})
    if not isinstance(functions, dict):
        return ["invalid [functions] table"]
    problems = []
    for name in sorted(sources | set(functions) | HANDLER_AUTH | REQUIRED_JWT):
        if name not in sources:
            problems.append(f"{name} has no index.ts")
        record = functions.get(name)
        expected = name not in HANDLER_AUTH
        if not isinstance(record, dict) or record.get("verify_jwt") is not expected:
            problems.append(f"{name} requires verify_jwt = {str(expected).lower()}")
    if config.get("auth", {}).get("enable_anonymous_sign_ins") is not False:
        problems.append("auth must explicitly disable anonymous sign-ins")
    return problems


def main():
    sources = {p.parent.name for p in (ROOT / "functions").glob("*/index.ts")
               if not p.parent.name.startswith("_")}
    with (ROOT / "config.toml").open("rb") as source:
        config = tomllib.load(source)
    problems = check(config, sources)
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    print(f"{len(sources)} functions, {len(sources - HANDLER_AUTH)} gateway JWT checks, "
          f"{len(HANDLER_AUTH)} explicit exceptions")
    return 0


if __name__ == "__main__":
    sys.exit(main())
