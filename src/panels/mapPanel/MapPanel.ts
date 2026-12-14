import { Subscriber, Dispatcher } from '../../Dispatcher';
import { AppEvent } from '../../enums/'
import { App } from '../../App'
import { Panel }  from '../'
import { IdInput, IdTextarea } from '../../controls';
import { Map } from '../../models';

export class MapPanel extends Panel implements Subscriber {

  private ctrlTitle: IdInput;
  private ctrlAuthor: IdInput;
  private ctrlDescription: IdTextarea;

  constructor() {
    // Stays open while the user works on the map; closes when closed, or
    // when another panel (e.g. a room's) is called up.
    super('mappanel', Handlebars.templates.MapPanel, { }, false);
    Dispatcher.subscribe(this);

    this.ctrlTitle = new IdInput('.js-title', this.elem).addEventListener('input', () => { App.map.title = this.ctrlTitle.value; App.header.title = this.ctrlTitle.value});
    this.ctrlAuthor = new IdInput('.js-author', this.elem).addEventListener('input', () => { App.map.author = this.ctrlAuthor.value; App.header.content = App.author(this.ctrlAuthor.value); });
    this.ctrlDescription = new IdTextarea('.js-description', this.elem).addEventListener('input', () => { App.map.description = this.ctrlDescription.value; });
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
  }
}
