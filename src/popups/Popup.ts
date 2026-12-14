import { pushUndoOnEdit } from "../util/undoOnEdit";

export class Popup {
  private id: string;
  protected elem: HTMLElement;

  constructor(id: string, template: any, args: Object) {
    this.id = id;
    this.elem = document.getElementById(id);
    this.elem.innerHTML = template(args);
    // Edits made in the popup (name, colors, ...) can be undone.
    pushUndoOnEdit(this.elem);
  }

  // Show the popup toolbar. It is docked at a fixed position, to the right
  // of the tool panel at the top of the map, so that it never covers the
  // map elements around the selection.
  protected show() {
    const toolpanel = document.getElementById('toolpanel');
    this.elem.style.left = toolpanel.offsetLeft + toolpanel.offsetWidth + 16 + "px";
    this.elem.style.display = 'flex';
    // Close any open overlays inside popup.
    let overlays = this.elem.querySelectorAll(".popup-overlay");
    for(let i = 0; i < overlays.length; i++) {
      (overlays[i] as HTMLElement).style.display = 'none';
    } 
  }

  protected hide() {
    this.elem.style.display = 'none';
  }
}