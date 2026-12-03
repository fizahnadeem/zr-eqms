"""Pydantic model to the OpenAPI subset Gemini's response schema accepts (architecture 2.5: response schema).

Done here, not by the SDK, so the schema sent is explicit and unit-tested: $refs inlined, titles and defaults
dropped, every property required (the model returns "" or [] for empty values) and property order kept.
"""

from typing import Any

from pydantic import BaseModel

_KEEP = ("type", "enum", "description", "maxLength", "minLength", "minimum", "maximum", "maxItems", "minItems")
_BOUNDS = {"exclusiveMinimum": "minimum", "exclusiveMaximum": "maximum"}


def _resolve(node: dict[str, Any], defs: dict[str, Any]) -> dict[str, Any]:
    if "$ref" in node:
        return _resolve(defs[node["$ref"].rsplit("/", 1)[-1]], defs)
    if "allOf" in node and len(node["allOf"]) == 1:
        return _resolve(node["allOf"][0], defs)
    return node


def _convert(node: dict[str, Any], defs: dict[str, Any]) -> dict[str, Any]:
    node = _resolve(node, defs)
    if "anyOf" in node:
        options = [option for option in node["anyOf"] if option.get("type") != "null"]
        if len(options) != 1:
            raise ValueError("unions are not supported in response schemas")
        converted = _convert(options[0], defs)
        converted["nullable"] = True
        return converted
    if "const" in node:
        return {"type": "string", "enum": [node["const"]]}
    out: dict[str, Any] = {key: node[key] for key in _KEEP if key in node}
    for source, target in _BOUNDS.items():
        if source in node:
            out[target] = node[source]
    if "enum" in out:
        out["type"] = "string"
    kind = out.get("type")
    if kind == "object":
        properties = node.get("properties", {})
        out["properties"] = {name: _convert(value, defs) for name, value in properties.items()}
        out["required"] = list(properties)
        out["propertyOrdering"] = list(properties)
    elif kind == "array":
        out["items"] = _convert(node["items"], defs)
    elif kind is None:
        raise ValueError("every schema node needs a type")
    return out


def response_schema(model: type[BaseModel]) -> dict[str, Any]:
    schema = model.model_json_schema()
    return _convert(schema, schema.get("$defs", {}))
