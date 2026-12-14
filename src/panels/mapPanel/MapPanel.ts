import { Subscriber, Dispatcher } from '../../Dispatcher';
import { AppEvent, RoomShape } from '../../enums/'
import { App } from '../../App'
import { Panel }  from '../'
import { IdInput, IdTextarea, IdColorPicker, IdShape, IdRange, IdLineStyle, IdPopup, Window } from '../../controls';
import { Map, Region, RegionStyle } from '../../models';

export class MapPanel extends Panel implements Subscriber {

  private ctrlTitle: IdInput;
  private ctrlAuthor: IdInput;
  private ctrlDescription: IdTextarea;

  // Regions tab
  private regionList: HTMLElement;
  private regionEditor: HTMLElement;
  private ctrlRegionName: IdInput;
  private ctrlRegionShape: IdShape;
  private ctrlRegionRounding: IdRange;
  private ctrlRegionLineStyle: IdLineStyle;
  private ctrlRegionLineWidth: IdRange;
  private ctrlRegionColor: IdColorPicker;
  private regionColorButtons: IdPopup[] = [];
  private regionColorType: string = 'fill';
  private selectedRegionId: string = null;

  constructor() {
    // Stays open while the user works on the map; closes when closed, or
    // when another panel (e.g. a room's) is called up.
    super('mappanel', Handlebars.templates.MapPanel, { }, false);
    Dispatcher.subscribe(this);

    this.ctrlTitle = new IdInput('.js-title', this.elem).addEventListener('input', () => { App.map.title = this.ctrlTitle.value; App.header.title = this.ctrlTitle.value});
    this.ctrlAuthor = new IdInput('.js-author', this.elem).addEventListener('input', () => { App.map.author = this.ctrlAuthor.value; App.header.content = App.author(this.ctrlAuthor.value); });
    this.ctrlDescription = new IdTextarea('.js-description', this.elem).addEventListener('input', () => { App.map.description = this.ctrlDescription.value; });

    // Regions tab
    this.regionList = this.elem.querySelector('.js-region-list');
    this.regionEditor = this.elem.querySelector('.js-region-editor');
    this.elem.querySelector('.js-add-region').addEventListener('click', () => { this.addRegion(); });
    this.ctrlRegionName = new IdInput('.js-region-name', this.elem).addEventListener('input', () => {
      const region = this.selectedRegion;
      if(region) { region.name = this.ctrlRegionName.value; this.renderRegions(); }
    });
    this.ctrlRegionShape = new IdShape('.js-region-shape', this.elem).addEventListener('change', () => {
      this.setRegionStyle('shape', this.ctrlRegionShape.value);
      this.updateRegionRounding();
    }) as IdShape;
    this.ctrlRegionRounding = new IdRange('.js-region-rounding', this.elem).addEventListener('input', () => { this.setRegionStyle('rounding', this.ctrlRegionRounding.value); });
    this.ctrlRegionLineStyle = new IdLineStyle('.js-region-linestyle', this.elem).addEventListener('change', () => { this.setRegionStyle('lineStyle', this.ctrlRegionLineStyle.value); }) as IdLineStyle;
    this.ctrlRegionLineWidth = new IdRange('.js-region-linewidth', this.elem).addEventListener('input', () => { this.setRegionStyle('lineWidth', this.ctrlRegionLineWidth.value); });
    this.ctrlRegionColor = new IdColorPicker('.js-region-color', this.elem).addEventListener('change', () => {
      this.setRegionStyle(this.colorProperty, this.ctrlRegionColor.color);
    }) as IdColorPicker;
    this.elem.querySelectorAll('.region-colortype').forEach((elem) => {
      const button = new IdPopup(elem as HTMLElement);
      this.regionColorButtons.push(button);
      elem.addEventListener('click', () => {
        this.regionColorButtons.forEach((b) => { b.selected = false; });
        button.selected = true;
        this.regionColorType = button.type;
        this.showRegionStyle();
      });
    });
    this.elem.querySelector('.js-clear-region-style').addEventListener('click', () => { this.clearRegionStyle(); });
    this.elem.querySelector('.js-delete-region').addEventListener('click', () => { this.deleteRegion(); });
  }

  notify(event: AppEvent, obj: any) {
    // The map was replaced (undo, another tab): show the new map's data.
    if(event == AppEvent.Replace) {
      if(this.elem.classList.contains('show')) this.fill();
      return;
    }
    if(event == AppEvent.More) {
      if(obj instanceof Map) {
        this.open();
        this.fill();
      }
      else {
        this.close();
      }      
    }
  }

  // Place map data in controls.
  private fill() {
    this.ctrlTitle.value = App.map.title;
    this.ctrlAuthor.value = App.map.author;
    this.ctrlDescription.value = App.map.description;
    if(!App.map.findRegion(this.selectedRegionId)) this.selectedRegionId = null;
    this.renderRegions();
  }

  //
  // Regions tab
  //

  private get selectedRegion(): Region {
    return App.map.findRegion(this.selectedRegionId);
  }

  // Rooms show region colors, so redraw the map after a region changes.
  private redraw() {
    Dispatcher.notify(AppEvent.Redraw, null);
  }

  // List the map's regions (color swatch and name); show the selected
  // region's name and color for editing.
  private renderRegions() {
    this.regionList.innerHTML = '';
    App.map.regions.forEach((region) => {
      const item = document.createElement('div');
      item.className = 'region-item' + (region.id == this.selectedRegionId ? ' selected' : '');
      const swatch = document.createElement('span');
      swatch.className = 'region-swatch';
      swatch.style.background = this.regionValue(region, 'fillColor') as string;
      const name = document.createElement('span');
      name.textContent = region.name;
      item.append(swatch, name);
      item.addEventListener('click', () => { this.selectRegion(region.id); });
      this.regionList.appendChild(item);
    });
    const region = this.selectedRegion;
    this.regionEditor.style.display = region ? 'block' : 'none';
  }

  private selectRegion(id: string) {
    this.selectedRegionId = id;
    const region = this.selectedRegion;
    if(region) {
      this.ctrlRegionName.value = region.name;
      this.showRegionStyle();
    }
    this.renderRegions();
  }

  // A style property of a region: the region's own value, or else the map
  // default from the render settings.
  private regionValue(region: Region, property: keyof RegionStyle) {
    return region[property] ?? (App.map.settings.room as any)[property];
  }

  // The region style property that the color picker currently edits.
  private get colorProperty(): keyof RegionStyle {
    switch(this.regionColorType) {
      case 'border': return 'borderColor';
      case 'name': return 'nameColor';
      case 'subtitle': return 'subtitleColor';
      default: return 'fillColor';
    }
  }

  // Show the selected region's style in the style controls.
  private showRegionStyle() {
    const region = this.selectedRegion;
    if(!region) return;
    this.ctrlRegionShape.value = this.regionValue(region, 'shape') as RoomShape;
    this.updateRegionRounding();
    this.ctrlRegionRounding.value = this.regionValue(region, 'rounding') as number;
    this.ctrlRegionLineStyle.value = this.regionValue(region, 'lineStyle') as any;
    this.ctrlRegionLineWidth.value = this.regionValue(region, 'lineWidth') as number;
    this.ctrlRegionColor.color = this.regionValue(region, this.colorProperty) as string;
  }

  // Rounding only applies to rectangular rooms.
  private updateRegionRounding() {
    const region = this.selectedRegion;
    this.ctrlRegionRounding.disabled = !region || this.regionValue(region, 'shape') != RoomShape.Rectangle;
  }

  private setRegionStyle(property: keyof RegionStyle, value: any) {
    const region = this.selectedRegion;
    if(!region) return;
    (region as any)[property] = value;
    if(property == 'fillColor') this.renderRegions();
    this.redraw();
  }

  // Clear the region's style: its rooms follow the render settings again
  // (except for what they set themselves).
  private clearRegionStyle() {
    const region = this.selectedRegion;
    if(!region) return;
    (['fillColor', 'borderColor', 'nameColor', 'subtitleColor', 'lineStyle', 'lineWidth', 'shape', 'rounding'] as (keyof RegionStyle)[])
      .forEach((property) => { delete region[property]; });
    this.showRegionStyle();
    this.renderRegions();
    this.redraw();
  }

  private addRegion() {
    const region = App.map.addRegion(`Region ${App.map.regions.length + 1}`, { fillColor: '#c8e6c9' });
    this.selectRegion(region.id);
    this.ctrlRegionName.focus().select();
  }

  private deleteRegion() {
    const region = this.selectedRegion;
    if(!region) return;
    new Window('Delete region', `Delete the region "${region.name.replace(/</g, '&lt;')}"? Its rooms will no longer be in a region.`, () => {
      App.map.removeRegion(region.id);
      this.selectedRegionId = null;
      this.renderRegions();
      this.redraw();
    }, () => {});
  }
}
