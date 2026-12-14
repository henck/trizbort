import { App } from '../App';

// Events by which panel and popup controls change the map. Custom controls
// (color pickers, object editor) dispatch non-bubbling CustomEvents, which a
// capturing listener on an ancestor still sees. Buttons (themes, add object)
// change the map on click.
const EDIT_EVENTS = ['input', 'change', 'click', 'drop', 'dropAsChild', 'delete'];

// Edits to the same control less than this many ms apart are one undo step,
// so typing a name is undone as a whole, not a letter at a time.
const GROUP_MS = 1000;

//
// Push an undo snapshot before controls inside `root` change the map.
// The listeners capture, so they run before the controls' own handlers,
// while the map is still unchanged. Events that change nothing (a click on
// a tab, say) push a snapshot identical to the last one, which pushUndo
// skips.
//
export function pushUndoOnEdit(root: HTMLElement) {
  let lastTarget: EventTarget = null;
  let lastTime = 0;
  const handler = (e: Event) => {
    const now = performance.now();
    if(e.target !== lastTarget || now - lastTime > GROUP_MS) App.pushUndo();
    lastTarget = e.target;
    lastTime = now;
  };
  EDIT_EVENTS.forEach((type) => root.addEventListener(type, handler, true));
}
