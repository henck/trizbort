import SimpleBar from 'simplebar';

//
// Give a scrollable element a custom scrollbar (SimpleBar), so that it looks
// the same in every browser and stays clear of rounded corners. The element
// must have a fixed height and must not set overflow itself: SimpleBar wraps
// its content in its own scrolling container. Styled in css/scrollbar.css.
//
export function addScrollbar(elem: HTMLElement): SimpleBar {
  return new SimpleBar(elem, { autoHide: true });
}
