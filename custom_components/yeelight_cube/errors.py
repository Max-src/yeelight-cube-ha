"""The errors the integration's actions and controls raise, their messages
translated (strings.json "exceptions"), so each message exists once:

- invalid(): the request cannot be done as asked (ServiceValidationError:
  the request must change: another value, turn the lamp on first...);
- failed(): the lamp or Home Assistant could not complete it
  (HomeAssistantError).

Every module raises through these; a helper that does not import Home
Assistant raises input_error.InputError instead, raised again here
(invalid_input)."""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from homeassistant.exceptions import HomeAssistantError, ServiceValidationError  # type: ignore

from .const import DOMAIN
from .input_error import InputError
from .lamp_protocol import LAMP_ERRORS
from .matter_commands import MatterCommandsUnavailable


def _placeholders(values: dict) -> dict[str, str]:
    return {key: str(value) for key, value in values.items()}


def invalid(key: str, **placeholders) -> ServiceValidationError:
    """A request that cannot be done as asked (``key``: its message)."""
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key=key,
        translation_placeholders=_placeholders(placeholders),
    )


def failed(key: str, **placeholders) -> HomeAssistantError:
    """A request the lamp or Home Assistant could not complete."""
    return HomeAssistantError(
        translation_domain=DOMAIN,
        translation_key=key,
        translation_placeholders=_placeholders(placeholders),
    )


def invalid_input(err: InputError) -> ServiceValidationError:
    """A helper's validation failure (InputError) as the action's error."""
    return invalid(err.key, **err.placeholders)


@contextmanager
def command_errors() -> Iterator[None]:
    """Around a control's or an action's lamp work done while the user
    waits (a select, a switch, an action that awaits the lamp): the lamp
    not reached, refusing, or a Matter server that cannot send the command
    becomes the translated command_failed error instead of "Unknown error"
    with a traceback. Errors already translated pass through."""
    try:
        yield
    except HomeAssistantError:
        raise
    except InputError as err:
        raise invalid_input(err) from err
    except (*LAMP_ERRORS, MatterCommandsUnavailable, TimeoutError) as err:
        raise failed("command_failed", error=str(err) or type(err).__name__) from err
