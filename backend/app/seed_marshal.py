"""
Build strict Pydantic write models from loose dicts (demo seed, imports).

Strips keys not defined on the model so ``extra='forbid'`` can succeed.
"""
from __future__ import annotations

from typing import TypeVar

from pydantic import BaseModel
from pydantic.alias_generators import to_camel

T = TypeVar("T", bound=BaseModel)


def _valid_keys_for_model(model: type[BaseModel]) -> set[str]:
    keys: set[str] = set()
    for name, finfo in model.model_fields.items():
        keys.add(name)
        if finfo.alias:
            keys.add(str(finfo.alias))
        keys.add(to_camel(name))
    return keys


def strip_to_model(data: dict, model: type[T]) -> T:
    allow = _valid_keys_for_model(model)
    d2 = {k: v for k, v in data.items() if k in allow}
    return model.model_validate(d2)
