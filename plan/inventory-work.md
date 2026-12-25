# Inventory: Find, Missing, Count (2026-12-25)

**Status: built on the branch `claude/orbitparts-improvements`, waiting for Harel to try it. Migration
0132 (`inventory_items.counted_at`).**

## Why

`/inventory` opened on every tool at once: an add box, two Short boxes, five groups, recent actions and
the whole shelf. A member comes for one of three things: take something, order what's missing, count.

## What it is

Tabs (`?tab=`, `components/inventory/work/`):

- **Find**: one search box (and Scan). A result has its count with − / +, and its place on the map. With
  nothing typed: what was used lately, then the kinds.
- **Missing**: what the robots miss, then what's under the season's count, each with Order (`orderItems`,
  which sends only what isn't on its way already).
- **Count** (`?at=<place>`): pick a zone or a drawer on the map, type only what differs, then "The rest is
  right as it says" (`saveCounts`). Each item keeps `counted_at`; the bar shows this month's share.
- **All items**: `InventoryView`, as it was. Every old link (`?group`, `?cat`, `?view`, `?loc`…) opens it.
