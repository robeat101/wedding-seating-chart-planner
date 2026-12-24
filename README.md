# Wedding seating chart planner

Plan who sits where: import your guest list, set out the room, and drag people
to their chairs, or let Auto-seat do a first pass.

**[Open the planner](https://robeat101.github.io/wedding-seating-chart-planner/)**

Plans are saved in your browser and never uploaded. Use File → Save a copy for a
backup, or to move a plan to another computer.

## Guest lists

Paste names or spreadsheet cells, or choose a CSV file. Columns are recognised
by their headers, and you can correct them before importing:

| Column | Notes |
| --- | --- |
| Name, or First name and Last name | The only one you need |
| RSVP | Attending, Declined, or blank |
| Groups (or Tags) | Separated by commas. The first sets the guest's color |
| Party (or Household) | Guests with the same party are kept together |
| Meal, Notes | Printed on the table lists |
| Table | Seats the guest there. A tag such as "Table 4" works too |

Import an updated list at any time. Guests are matched by name and keep their
seats. Files saved by the first version of this app still open.

## Shortcuts

| Key | Action |
| --- | --- |
| Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z | Undo, redo |
| Cmd/Ctrl+S | Save a copy |
| / | Search guests |
| Esc | Clear the selection |
| Arrow keys, Shift+arrows | Move the focused table by 6 in or 2 ft |
| Alt while dragging a table | Turn off snapping |
| Cmd/Ctrl+scroll, or pinch | Zoom |

## Working on it

Plain HTML, CSS and JavaScript modules, with no build step or dependencies.

```bash
npm start   # http://localhost:8770
npm test
```

- `js/model.mjs`, `geometry.mjs`, `checks.mjs`, `autoseat.mjs`, `csv.mjs`,
  `files.mjs`, `store.mjs`: the plan and its rules. No page code, so Node can
  test them
- `js/main.mjs`: connects the plan to the page
- `js/room.mjs`, `guests.mjs`, `details.mjs`, `dialogs.mjs`, `print.mjs`: one
  file per part of the page
