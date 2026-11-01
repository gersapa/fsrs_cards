"""Maintenance-module errors."""

from __future__ import annotations


class BackupError(Exception):
    """A library backup could not be created or read."""
