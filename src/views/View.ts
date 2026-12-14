import { Model } from '../models'
import { IScreen } from '../drawing/IScreen';
import { Rect } from '../util/Rect';

export class View {
  id: string;
  selected: boolean;

  constructor() {
    this.selected = false;  
  }

  getModel() : Model {
    return null;
  }  

  draw(canvas: IScreen, hover: boolean) {
  }

  clear(canvas: IScreen): Rect {
    return;
  }

  drawSimple(canvas: IScreen, hover: boolean) {
  }  

  drawHandles(canvas: IScreen, mouseX: number, mouseY: number, selectionSize: number, hover: boolean) {
  }

  get movingSelectable(): boolean {
    return false;
  }

  isSelected() {
    return this.selected;
  }

  select() {
    this.selected = true;
  }

  unselect() {
    this.selected = false;
  }

  isIn(x: number, y: number, width: number, height: number) {
    return false;
  }

  // Is this view entirely inside a selection area (box or lasso)? The area
  // is given as a test of whether a point lies inside it. Used to decide
  // what an area selection selects. (Not to be confused with isIn, which
  // tests for overlap and is used for rendering.)
  isEnclosedBy(contains: (x: number, y: number) => boolean): boolean {
    return false;
  }

  isPointIn(x: number, y: number) {
    return false;
  }
}