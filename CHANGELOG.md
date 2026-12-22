# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.2.0] - 2026-12-22

### Added

- **Paste files while editing**: a screenshot or files pasted into a to-do being edited in place attach to it at once, and the edit stays open. Copied text still pastes as text.

### Changed

- A list opens at its top, rather than wherever the one before it was scrolled to.

### Fixed

- Switching lists shows the list right away, however long it is, instead of a second later. A long section unfolding, or a search being cleared, no longer holds the popup up either.
- The open tab's menu closes when another list opens (a new one that was still being saved, say), instead of turning into that list's menu.
- <kbd>Tab</kbd> goes past the to-dos in one step, instead of stopping at each one's drag handle and losing the focus there.
- A list's tab moved with <kbd>Alt</kbd> and the arrows keeps the focus, to move it further.

### Security

- Updated css-what, domutils, parse5 and semver, used only to build and check the extension, past their published advisories.

## [2.1.3] - 2026-12-09

### Added

- **Hide or archive a list** from its tab's menu. Hidden, a list has no tab, but its to-dos still show in All and Today, remind and count. Archived, it's put away, to-dos and all: they leave every view, the badge and reminders. Both can be undone right away, and Settings › Lists brings them back.
- **Keep a list on this device** from its tab's menu, after confirming: its to-dos stop syncing, and new ones added to it here, or moved into it, stay here too. A to-do moved out of it syncs like the rest of its new list, unless it was kept on the device by hand; syncing the list again leaves those kept by hand on the device too. A cloud mark on the tab says so, and the same menu syncs the list again.
- **Drag a list's tab** along the strip to put it elsewhere among the lists, or move it with <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>→</kbd>. All, Today and the Inbox stay first.
- **Already there?** While a to-do is being written, a note under the input says when an open to-do with the same text is already on this list, or in which list it is. It can still be added.
- A tab's tooltip says how many to-dos are left there, in the app's own tooltip.
- **Sort by when done**: "Recently done", under a tab's Sort by, puts the done to-dos most recently checked off first. A to-do notes when it's checked off from now on; one done before goes by when it last changed.
- **Search**: the pencil beside the input (or <kbd>Ctrl</kbd>+<kbd>F</kbd>) turns it into a search of the list on show. To-dos with every word typed in their text, or in the page they came from, show as it's typed, in any case and without the accents. <kbd>Enter</kbd> or <kbd>↓</kbd> goes to them; <kbd>Esc</kbd> clears the search, then goes back to writing, where the to-do being written is still there. When other lists hold more, a button searches them all. A hidden to-do is never found by its text.
- **Put the sections in your order**: drag To do, In progress or Done by its title to put it elsewhere, In progress first, say, or move it with <kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>↓</kbd> on its title. While one is dragged, they all fold to their titles, and open again as they were once it's dropped. The order is kept on every device, and in backups.
- **Tags as you type**: typing `#` brings up the tags in use, narrowing as more is typed, wherever a to-do is written: the input, a to-do edited in place or in full, and the search. The arrow keys choose one, <kbd>Tab</kbd> (the first, until the arrows move) or <kbd>Enter</kbd> (once chosen) takes it, and <kbd>Esc</kbd> closes them.

### Changed

- **A backup has everything**, and importing it brings everything back as it was: lists hidden or archived, the trash, the files attached on this device, the open tab, folded sections, tips already seen and lists kept on this device. Adding a backup to your to-dos takes its settings too now: its sorts, and its stages alongside your own (one with the same name under the same status is the same stage). Replacing your to-dos with their own backup moves their files to the copies imported, rather than storing them twice. The import says how many to-dos went back to the trash, and which files didn't fit or couldn't be saved; exporting a backup too big to import again whole says so. Older backups still import.
- Checking off the last to-do celebrates with confetti alone; the progress bar no longer bounces.
- Settings slide back out to the right when they close, as they slid in.
- A dialog keeps its title and its buttons in view; when the popup is too short for it, only what's between them scrolls.
- **Edit in full** opens just the form: saving or canceling it closes it, rather than leaving the to-do open to read.
- Settings › Lists shows where each list stands: an open eye while it has its tab, crossed out without one; an archive box, or a way back out of it while it's archived. Each button's tooltip says what a click does.
- While a menu is open, the to-do or the tab it's for is lit up.
- The note that a to-do is already there is its words alone, centered.

### Fixed

- A right-click with a menu open opens the menu of what's under the pointer (another to-do, or a tab) instead of the browser's own.
- Clicking a tab while its menu is open closes the menu, instead of opening it again.
- Removing a to-do's date in its full form takes the time away with it.
- A to-do's arrow stays at the far end of its line after the row was edited and left with a click elsewhere, instead of staying clear of buttons that no longer show.
- Menus and their submenus stay whole in the popup, rather than spill past its edge: a tab's menu opens below the pointer, from where it slides into view, and a submenu with no room beside its menu goes over it.
- Every icon-only button has a tooltip, the keyboard shortcuts' close button and a waiting file's remove button among them.

### Security

- Updated cross-spawn, node-forge and minimatch, used only to build and test, past their published advisories.

## [2.1.2] - 2026-11-27

### Added

- **Several lines**: <kbd>Shift</kbd>+<kbd>Enter</kbd> starts a new line in a to-do, in the input, when editing in place and in the full view. Markdown and copied text keep the lines under the to-do.
- **Hold to see it all**: each to-do shows one line, cut short, with its date and marks still in view. Holding <kbd>Shift</kbd> over one, or on the one picked with the arrow keys, shows all of it, and the wheel still scrolls. The key can be Alt, Ctrl or none instead, in Settings › Appearance.
- **Nothing lost on closing**: closing the popup keeps the to-do being written, a to-do being edited, the dialog left open (and what was typed or picked in it), the settings, and list names being typed, until they're saved or closed. After more than five minutes away, it opens fresh.
- **Links**: hovering a to-do's link icon shows the address, and clicking it opens the page. Copy link sits under Copy text in the row menu, and beside the link in the full view.
- Each skin writes the progress bar with its own tool: a felt-tip marker on the sticky board, chalk on the chalkboard, a quill on the scroll and a ballpoint on Minimal.
- Toasts have a close button at their right end.
- **List tab menus**: right-click a list tab, or click the open one again, to mark all its to-dos as done, erase them all, or delete the list, after confirming. Done and erased ones can be undone.
- **Clickable chips**: a to-do's date opens Schedule, its repeat mark (naming the rule) opens Repeat, its Today chip goes to the Today tab, the pin unpins, and the not-synced mark syncs it.
- **See it whole**: a to-do cut short gets an arrow that opens it in place, and folds it back; left alone for a few seconds, it folds back by itself.
- One-time tips point out what's easy to miss: how to see a long to-do whole, the tabs' menus, and the row menu's key.
- **Add with details**: once something is written, a button joined to the add button (or <kbd>Ctrl</kbd>+<kbd>Enter</kbd>) opens the full form for it, with the date and repeat understood from the text, to add it from there.
- **Edit in full**: a to-do's menu, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> on it, or a button beside its own editor (taking what's typed along) opens its full form.
- <kbd>Ctrl</kbd>+<kbd>C</kbd> on a to-do copies its text.
- <kbd>Ctrl</kbd>+<kbd>.</kbd> opens the settings and <kbd>Ctrl</kbd>+<kbd>?</kbd> the shortcuts.
- Right-click a to-do for its menu, as from ⋯.
- Settings sections fold away from their titles (all but About), and stay folded on the device.
- **Statuses**: a to-do is to do, in progress or done, and the list shows each in its own section, each folding away from its title (remembered on the device). <kbd>I</kbd> sets a to-do in progress (and back), its box half filled; its menu's Status, or the chip after its text, picks any status. Stages of your own go under each (like "Review" under In progress, or "Shipped" under Done), in Settings › Stages, synced. Deleting a stage keeps its to-dos where they stand.
- **Attachments**: paste a screenshot or files on a to-do (<kbd>Ctrl</kbd>+<kbd>V</kbd>), drop them on it, or pick them from its menu. A paperclip on the row counts them, and the full view lists them: pictures as thumbnails that open big, and every file to download or remove; pictures copy too. Pasted or dropped in the input, they're attached once the to-do is added; its full form (and a to-do's edit form) lists them as the full view does, with Attach. Attachments stay on the device, not synced, up to 10 MB each, 10 to a to-do and 100 MB in all, and are hidden with a hidden to-do's text.
- **Sorting**: each list (and All, Today, Inbox) sorts its own way from its tab's menu, under Sort by: my order (the default, dragged into place), newest or oldest first, due date (soonest first, undated last), or A to Z. The choice syncs, and a sorted tab shows the sort's icon. Pinned to-dos still lead, and to-dos drag and move up or down only in my order.

### Changed

- Editing a to-do in place uses as many lines as it shows, instead of squeezing it onto one, and a single click on its text starts it (hidden text still needs Enter or Edit).
- Hovering a row shows only its menu and drag handle; View and Edit show near its end, and Erase moved into the menu, along with Edit. Menu items name their keys.
- The keyboard shortcuts open in a dialog on click, grouped, and list the mouse's ways too. Tooltips and menu items with a shortcut show its keys.
- Dragging across a to-do's text selects it, rather than starting to edit.
- A to-do just added scrolls into view at the end of a long list.
- Links take a light tint of the accent on hover.
- Tabs with nothing left to do (empty, or all done) step back, muted.
- The popup opens with the open list's tab in view, however far along the tabs it is.
- A list's icon field in settings says what it takes, an emoji, a symbol, or a letter or number, and shows a + while empty.

### Fixed

- Only one row menu opens at a time.
- The full form's text field shows its whole focus outline, no longer cut off at the top.
- A to-do's chips are all the same size and, but for dates, the same color, centered on their line alike in every skin and 4px apart, the arrow at the end included, on one line or opened.
- The full view scrolls when it's taller than the popup, instead of squeezing its details over each other, and opens with the focus on Copy.
- Toasts stay while the pointer is on them (or the focus is in them), even with two showing or another arriving, and go on once it leaves.
- A list made from the tabs no longer pulls the view or the focus away when another tab was picked, another name is being typed, or the settings opened while it saved.
- The ruled lines run across an empty page, behind its note.
- A quick second click on a toast (a double-click on Undo) no longer lands on the list behind it.

## [2.1.0] - 2026-11-22

### Added

- **Lists**: sort to-dos into lists, shown as tabs, with an "All" view. Lists are managed in settings (rename, add an emoji, reorder, delete), and to-dos move between them from the row menu.
- **Tags**: `#words` in a to-do become chips; clicking one shows only to-dos with that tag. Typing `#` suggests tags already in use.
- **Dates**: give a to-do a due date, with an optional time, by typing it ("call Sam tomorrow 3pm", "dentist next friday", "call back in 2 hours") or picking it from the row menu. A chip shows when it's due, in red once overdue.
- **Repeats**: to-dos can repeat every few minutes, hours, days, weeks or months, on weekdays, or on chosen days ("water plants every 3 days", "standup every weekday at 9am"). Checking one off moves it to its next date, keeping its time and its day of the month: one due on the 31st is back on the 31st after a shorter month.
- **Reminders**: optional notifications when to-dos are due (or up to an hour before), with Done and Snooze buttons in Chrome and Edge, a daily summary at a chosen time, and gentle nudges about overdue ones. The notifications permission is only requested when they're turned on.
- **Toolbar badge**: counts what's due today and overdue, or all open to-dos, or nothing.
- **Add from a page**: select text, right-click, and pick "Add to Swift TODO". Each line becomes a to-do, linked back to the page.
- **Export and import**: a JSON backup that can be imported again (adding to or replacing your to-dos), Markdown and CSV exports, and copying the current list as text.
- **Today**: a view of what's due or overdue, plus anything added to it from the row menu.
- **Focus mode**: one to-do at a time, with Done and Skip, and a focus timer that keeps running with the popup closed, counting down on the toolbar badge.
- **Skins**: Notepad, Sticky board, Chalkboard, Scroll, Minimal and Aurora, each in light and dark, with eight accent colors and a theme setting (system, light or dark). To-dos are written in each skin's own hand, and the accent leads highlights, hover, focus and selection.
- **View in full** (⋯ menu, a row button, or <kbd>V</kbd>): the whole to-do with nothing covering it, every detail, Copy, and an edit form for its text, date and time, repeat, list, link, Today, pin and hiding.
- **Pins**: pin a to-do to the top of its list (⋯ menu or <kbd>P</kbd>).
- **Hidden text**: hide a to-do's text, for passwords and secrets. It's scribbled over in the skin's style until revealed, and notifications say "A hidden to-do" instead. The text is still stored and synced as written, and kept in JSON backups; Markdown, CSV and copied text show it only as hidden.
- **Links**: give any to-do a link, and open it from the menu.
- **Repeat history**: each check-off of a repeating to-do is kept (the latest 30) and shown in its full view; it moves to the bottom when checked off, with Undo.
- **Copy** a to-do's text from its menu.
- **Settings**, in the popup: appearance, lists, reminders, focus, your data, and about.
- A row menu (⋯, or <kbd>M</kbd> on a row) for viewing, copying, pinning, scheduling, repeating, hiding, links, moving, Today and sync.
- Focus mode says so with a banner and a way back, remembers skipped to-dos, and takes a custom timer length.
- Every icon-only button has a tooltip.
- After "Add to Swift TODO", a short note on the page confirms it.
- The app's own dropdowns, date and time pickers, checkboxes and number steppers, in place of the browser's.
- The version shows at the bottom of the popup, linking to its release notes.

### Fixed

- The rounded Nunito font now shows in Chrome and Edge, which had been replacing it with the system font.
- Tag chips are readable in the dark theme.
- The shortcut to open the popup is now <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>. <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> is taken by Chrome and Edge, so it did nothing there.

### Changed

- New permissions, none of which shows a warning when the update installs: **context menus**, **active tab** and **scripting** for "Add to Swift TODO" (the selected text is read only when you pick it), and **notifications** as an optional permission, asked for only when reminders are turned on.
- The keyboard shortcuts list shows each action on the left and its keys on the right, as key caps.
- The keyboard shortcuts open on click as well as on hover, so they also work on touch screens.

## [2.0.0] - 2026-11-21

A full rewrite.

### Added

- Support for Edge and Firefox (140 or later), alongside Chrome.
- Sync across devices through the browser account, with no sign-up. Browser sync holds a few hundred to-dos; past that, new ones stay on the device and move to sync once there is room.
- A sync toggle on each to-do, to choose which ones stay synced when space runs short.
- Checking off to-dos, with a pencil that fills up as you go and a small celebration when everything is done.
- A "Done" section that collects checked to-dos, can be folded away, and erases them all at once.
- Reordering by drag and drop or with <kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd>.
- Undo after deleting or clearing to-dos.
- A trash on each device: erased to-dos can be restored or deleted for good, and are cleared after 30 days.
- Full keyboard control, and <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> to open the popup.
- A dark theme that follows the system.
- A character counter near the 500-character limit.

### Changed

- New design, based on the extension icon: a ruled notepad on a desk, with a blueprint-style dark theme.
- To-dos are stored with the browser's extension storage instead of the popup's local storage.
- Built on Manifest V3, which Chrome requires.

### Removed

- The `activeTab` permission, which was never needed.
- Fonts and icons loaded from other websites; everything now ships with the extension.

## [1.1.1] - 2026-11-20

### Added

- Scrolling for long lists.

## [1.1.0] - 2018-05-22

First stable release, for Chrome.

[2.2.0]: https://github.com/eoussama/swift-todo/compare/v2.1.3...HEAD
[2.1.3]: https://github.com/eoussama/swift-todo/compare/v2.1.2...v2.1.3
[2.1.2]: https://github.com/eoussama/swift-todo/compare/v2.1.0...v2.1.2
[2.1.0]: https://github.com/eoussama/swift-todo/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/eoussama/swift-todo/compare/v1.1.1...v2.0.0
[1.1.1]: https://github.com/eoussama/swift-todo/compare/1.1.0...v1.1.1
[1.1.0]: https://github.com/eoussama/swift-todo/releases/tag/1.1.0
