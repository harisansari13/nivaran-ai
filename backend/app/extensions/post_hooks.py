"""Async/sync post-submission and post-resolution hook registry (notifications, webhooks, portal sync)."""

from __future__ import annotations

import asyncio
import inspect
import logging
from typing import Any, Callable, Dict, List, Optional, Tuple

logger = logging.getLogger("nivaran.extensions.post_hooks")

PostHookFn = Callable[[Dict[str, Any]], Any]

_POST_HOOKS: List[Tuple[str, str, PostHookFn]] = []


def register_post_hook(event: str = "post_submission", name: Optional[str] = None):
    """Register a sync or async post-hook for a lifecycle event ('post_submission' or 'post_resolution')."""
    normalized_event = (event or "post_submission").strip().lower()

    def _decorator(fn: PostHookFn) -> PostHookFn:
        hook_name = (name or "").strip() or fn.__name__
        _POST_HOOKS.append((normalized_event, hook_name, fn))
        return fn

    if callable(event):
        fn = event
        _POST_HOOKS.append(("post_submission", fn.__name__, fn))
        return fn
    return _decorator


def get_registered_post_hooks(event: Optional[str] = None) -> List[Tuple[str, str, PostHookFn]]:
    """Return registered post-hooks (optionally filtered by event)."""
    if event is None:
        return list(_POST_HOOKS)
    ev = event.strip().lower()
    return [item for item in _POST_HOOKS if item[0] in {ev, "*"}]


def clear_post_hooks() -> None:
    """Clear all registered post-hooks (useful for test isolation)."""
    _POST_HOOKS.clear()


async def run_post_hooks(event: str, context: Dict[str, Any]) -> List[str]:
    """Execute registered hooks for `event`; failures are logged safely and never drop tickets."""
    executed: List[str] = []
    for _ev, hook_name, fn in get_registered_post_hooks(event):
        try:
            result = fn(context)
            if inspect.isawaitable(result):
                await result
            executed.append(hook_name)
        except Exception as exc:
            logger.warning(
                "Extension post-hook '%s' (%s) failed safely: %s",
                hook_name,
                event,
                exc,
            )
    return executed


def run_post_hooks_sync(event: str, context: Dict[str, Any]) -> List[str]:
    """Synchronous runner for worker-thread nodes (`action_node`) with safe exception isolation."""
    executed: List[str] = []
    for _ev, hook_name, fn in get_registered_post_hooks(event):
        try:
            if inspect.iscoroutinefunction(fn):
                asyncio.run(fn(context))
            else:
                result = fn(context)
                if inspect.isawaitable(result):
                    async def _consume(aw):
                        return await aw

                    asyncio.run(_consume(result))
            executed.append(hook_name)
        except Exception as exc:
            logger.warning(
                "Extension post-hook '%s' (%s) failed safely: %s",
                hook_name,
                event,
                exc,
            )
    return executed
