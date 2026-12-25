"""Fingerprint beacon: cookieless 'have we seen you before?' check."""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from fastapi import APIRouter, Path, Response
from pydantic import BaseModel, Field, StringConstraints

from ..config import get_settings
from ..services.beacon import BeaconRegistry

router = APIRouter(prefix="/api/beacon", tags=["beacon"])

Hex64 = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Hex64Path = Annotated[str, Path(pattern=r"^[0-9a-f]{64}$")]
ComponentName = Annotated[str, StringConstraints(pattern=r"^[a-z0-9_.-]{1,48}$")]


class BeaconIn(BaseModel):
    fingerprint: Hex64
    components: dict[ComponentName, Hex64] = Field(default_factory=dict, max_length=64)


@lru_cache(maxsize=1)
def registry() -> BeaconRegistry:
    s = get_settings()
    return BeaconRegistry(s.store_max_entries, s.store_ttl_seconds)


@router.post("")
def beacon(body: BeaconIn, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return registry().record(body.fingerprint, body.components)


@router.delete("/{fingerprint}")
def forget(fingerprint: Hex64Path, response: Response) -> dict:
    """Delete a stored fingerprint and its component hashes immediately."""
    response.headers["Cache-Control"] = "no-store"
    return {"deleted": registry().forget(fingerprint)}


@router.get("/stats")
def stats() -> dict:
    return registry().stats()
