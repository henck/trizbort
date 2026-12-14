---
layout: post
title:  "Trizbort updates December 2026"
date: 2026-12-14
categories: trizbort update
---

A big round of updates: regions, room search, lasso selection, a tidier interface, more reliable saving, SVG and PDF export that match the editor, and a number of bug fixes.

<!--more-->

## Regions

* Regions can be used to group rooms and give them a shared visual style.
* A region can override any part of a room's style.
* Regions in maps imported from the desktop version of Trizbort become regions here, with their colors and rooms.

## Finding and selecting

* **Room search.** A new search box in the status bar finds rooms by name or subtitle. Press <kbd>Enter</kbd> to pan to the first match and select it; press it again to step through the other matches. <kbd>Ctrl/⌘</kbd><kbd>F</kbd> jumps to the search box, and <kbd>Esc</kbd> takes you back to the map.
* **Lasso selection.** Hold <kbd>Shift</kbd> and drag on an empty part of the map to draw a freehand selection around exactly the rooms you want.
* **Stricter box selection.** Dragging a box now only selects what lies entirely inside it, instead of everything it touches.
* <kbd>Ctrl</kbd>+drag adds a box to the current selection, and <kbd>Ctrl</kbd>+click on a selected element now unselects it.

## Building the map

* **Easier connections.** The small connection points on a room's edges are much easier to hit. You can start a connection from just outside the room, and a connection snaps to a nearby point when you drop it, so you no longer have to hit the circle exactly.
* The toolbar for a selected element (room, note, or connector) is now docked to the top of the screen. Previously it would float over the element, making it difficult to draw connectors upwards.
* Pasted rooms now appear under the mouse cursor (respecting the current map pan position).
* Dragging a selection now also moves the loose ends of any selected connectors.
* Panning the map no longer cancels the Add room, Add note or Add block tool.
* Default grid size is now 16px.
* Each connector can now have its own curve strength, set in the connector panel.

## Saving and undo

* **Your work is saved as you go.** Your map is saved a moment after every change, just in case your tab or browser crashes. Previously it was only saved when the page was closed.
* If you have Trizbort open in more than one tab, the tabs no longer overwrite each other's work: a tab picks up changes saved by another tab, and asks which version to keep if both were changed at once.
* Changes made in the side panels and in the toolbar (names, descriptions, colors, objects, and so on) can now be undone. Previously they weren't part of the undo stack at all.

## Interface

* The main menu shows all its sections (File, Settings, Code generation) at once, instead of one at a time.
* Menus and panels that are too long for the window now have slim scrollbars that look the same in every browser.
* The menu icon turns into a cross while the menu is open.
* The help panel (the <kbd>?</kbd> icon) now also explains box and lasso selection. Clicking the icon again, or pressing <kbd>Esc</kbd>, closes it.
* Map & Region settings and Render settings stay open while you work on the map, until you close them or open another element's panel.
* Description boxes fill their panel, the color picker reads clicks correctly in a scrolled panel, and the sliders, buttons, tabs, menu and panels have been tidied up throughout.

## Export and code generation

* **PDF export.** Maps can now be exported as PDF, with the same fonts as on screen.
* **SVG and PDF export match the editor.** Exported files now look like the map on screen: word-wrapped room names, subtitles and note text, room objects, connector labels and one-way arrows, curved connectors, start and end rooms, the hand-drawn style, and all your render settings.
* Room subtitle colors, text wrapping and note borders are now drawn correctly in the editor too.
* The start room is now kept when a map is saved. Before, it was lost every time.
* ZIL code generation no longer fails on maps with objects in them, and Inform 7 and YAML generation now include all objects, including objects inside other objects.
