"""Maintenance-module errors."""

from __future__ import annotations


class BackupError(Exception):
    """A library backup could not be created or read."""


class InvalidBackupRequest(BackupError):
    """A backup setting, destination, or source file is not usable."""


class BackupConflict(BackupError):
    """A backup destination already exists and overwrite was not allowed."""
