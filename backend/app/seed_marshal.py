"""
Build strict Pydantic write models from loose dicts (demo seed, imports).

Strips keys not defined on the model so ``extra='forbid'`` can succeed.
"""
from __future__ import annotations

from typing import TypeVar, get_args, get_origin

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


def _resolve_field_name(model: type[BaseModel], key: str) -> str | None:
    if key in model.model_fields:
        return key
    for name, finfo in model.model_fields.items():
        if finfo.alias == key or to_camel(name) == key:
            return name
    return None


def _nested_list_model(annotation: object) -> type[BaseModel] | None:
    """If annotation is list[Model] (or Optional thereof), return Model."""
    origin = get_origin(annotation)
    args = get_args(annotation)
    if origin is list and args:
        inner = args[0]
        if isinstance(inner, type) and issubclass(inner, BaseModel):
            return inner
    for a in args or ():
        if a is type(None):
            continue
        found = _nested_list_model(a)
        if found is not None:
            return found
    return None


def _nested_model(annotation: object) -> type[BaseModel] | None:
    """If annotation is Model (or Optional[Model]), return Model. Not list[Model]."""
    if _nested_list_model(annotation) is not None:
        return None
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return annotation
    for a in get_args(annotation) or ():
        if a is type(None):
            continue
        found = _nested_model(a)
        if found is not None:
            return found
    return None


def _strip_dict(data: dict, model: type[BaseModel]) -> dict:
    allow = _valid_keys_for_model(model)
    out: dict = {}
    for k, v in data.items():
        if k not in allow:
            continue
        field_name = _resolve_field_name(model, k)
        if field_name is None:
            out[k] = v
            continue
        ann = model.model_fields[field_name].annotation
        list_model = _nested_list_model(ann)
        if list_model is not None and isinstance(v, list):
            out[k] = [_strip_dict(item, list_model) if isinstance(item, dict) else item for item in v]
            continue
        obj_model = _nested_model(ann)
        if obj_model is not None and isinstance(v, dict):
            out[k] = _strip_dict(v, obj_model)
            continue
        out[k] = v
    return out


def strip_to_model(data: dict, model: type[T]) -> T:
    """Strip unknown keys (incl. nested list[Model] / Model fields) for extra=forbid writes."""
    return model.model_validate(_strip_dict(data, model))
