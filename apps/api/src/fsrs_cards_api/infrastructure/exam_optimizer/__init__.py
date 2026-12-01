"""Read-only adapter around the Revision Planner library (ADR 0174).

Only this package imports ``revision_planner``. The adapter builds neutral
snapshots and scenarios, runs forecasts and searches, and maps results to
app-owned JSON; it never writes cards, due dates, presets, or review logs.
"""
