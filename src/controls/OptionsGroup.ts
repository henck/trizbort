import { Control, IdPopup } from "./";

/**
 * Base class for controls that offer two or more selectable elements,
 * only one of which can be selected at any time.
 */
export abstract class OptionsGroup extends Control {
  protected _value: any;
  protected _values: any = {};

  constructor(elem: HTMLElement|string, elements: {value: number | string, htmlEl: string}[], base?: HTMLElement) {
    super(elem, base);

    this.elem.innerHTML = this.template;

    elements.forEach(el => {
      // A click selects the option and tells listeners about the change.
      this._values[el.value] = new IdPopup(el.htmlEl, this.elem).addEventListener('click', () => {
        this.value = el.value;
        this.elem.dispatchEvent(new CustomEvent('change'));
      });
    });
  }

  get dataset(): Object {
    return {}
  }

  get template(): string {
    return '';
  }

  selectValue(val: any) {
    for (const v in this._values) {
      if (this._values.hasOwnProperty(v)) {
        this._values[v].selected = false;
      }
    }
    this._values[val].selected = true;
  }

  // Select an option without a change event: setting a value in code (e.g.
  // to show a room's shape in its panel) must not write it back.
  setValue(val: any) {
    this._value = val;
    this.selectValue(this._value);
  }

  set value(val: any) {
    this.setValue(val);
  }    

  get value(): any {
    return this._value;
  }

}