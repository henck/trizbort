import { Subscriber, Dispatcher } from '../../Dispatcher';
import { AppEvent } from '../../enums/'
import { App } from '../../App'
import { Panel }  from '../'
import { IdInput, IdTextarea, IdColorPicker, Window } from '../../controls';
import { Map, Region } from '../../models';

export class MapPanel extends Panel implements Subscriber {

  private ctrlTitle: IdInput;
  private ctrlAuthor: IdInput;
  private ctrlDescription: IdTextarea;

  // Regions tab
  private regionList: HTMLElement;
  private regionEditor: HTMLElement;
  private ctrlRegionName: IdInput;
  private ctrlRegionColor: IdColorPicker;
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
    this.ctrlRegionColor = new IdColorPicker('.js-region-color', this.elem).addEventListener('change', () => {
      const region = this.selectedRegion;
      if(region) { region.color = this.ctrlRegionColor.color; this.renderRegions(); this.redraw(); }
    }) as IdColorPicker;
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
      swatch.style.background = region.color;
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
      this.ctrlRegionColor.color = region.color;
    }
    this.renderRegions();
  }

  private addRegion() {
    const region = App.map.addRegion(`Region ${App.map.regions.length + 1}`, '#c8e6c9');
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
