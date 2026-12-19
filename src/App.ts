import { Map } from './models'
import { Dispatcher } from './Dispatcher'
import { Values, AppEvent, MouseMode } from './enums/'
import { Editor } from './Editor'
import { Tabs, IdGuide, Header } from './controls'
import { BlockPopup, ConnectorPopup, NotePopup, RoomPopup } from './popups/'
import { BlockPanel, ConnectorPanel, RenderPanel, MapPanel, MenuPanel, NotePanel, RoomPanel, ToolPanel } from './panels'
import { MapJSON } from './io/mapJSON'
import { Selection } from './Selection'
import { ValidationResult } from './util/MapValidation'

export class App {
  // - App holds the current map.
  // - App holds the current zoom and view center
  //   so that GUI components may access and change them globally.
  // - App also manages the selection of views.
  static map: Map = new Map();
  static mainHTMLCanvas: any;
  static bgHTMLCanvas: any;
  static zoom: number = 1;
  static centerX: number = 0;
  static centerY: number = 0;
  static devicePixelRatio: number = window.devicePixelRatio;
  static mouseMode: MouseMode = MouseMode.None;
  static undoStack: Array<string> = new Array<string>();
  static selection: Selection; 
  static header = new Header();
  static viewID = Values.VIEWS_FIRSTID;
  // Problems found on the map while validation mode is on; null when it is off.
  static validation: ValidationResult = null;

  static initialize() {
    App.mainHTMLCanvas = document.getElementById('main-canvas');
    App.bgHTMLCanvas = document.getElementById('bg-canvas');
    App.selection = new Selection();
    
    // Intialize GUI components:
    App.createComponents();

    Tabs.initialize();
  }

  // Create all GUI components:
  static createComponents() {
    new Editor();
    new RenderPanel();
    new MapPanel();
    new MenuPanel();
    new NotePanel();
    new NotePopup();
    new ToolPanel();
    new BlockPanel();
    new RoomPopup();
    new RoomPanel();
    new BlockPopup();    
    new ConnectorPanel();
    new ConnectorPopup();

    IdGuide.guide("Welcome to Trizbort.io!", "To start building your map, click the <b>room icon</b> in the tool bar and click anywhere on the map to place your first room (or press <kbd>Ctrl/⌘</kbd><kbd>1</kbd>).");
  }  

  static pushUndo() {
    let json = MapJSON.save(this.map);
    // Skip a snapshot identical to the last one (nothing changed in between).
    if(this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] == json) return;
    this.undoStack.push(json);
    if(this.undoStack.length > 100) {
      this.undoStack.shift();
    }
  }

  static undo() {
    // Skip snapshots identical to the current map (pushed before an action
    // that then changed nothing), so that undo always undoes something.
    let current = MapJSON.save(this.map);
    while(this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] == current) {
      this.undoStack.pop();
    }
    if(this.undoStack.length == 0) return;
    let json = this.undoStack.pop();
    this.map = MapJSON.load(json);
    Dispatcher.notify(AppEvent.Replace, null);
  }

  static author(val: string): string {
    return (val? 'A map by ' + val : '');
  }

  static getNewViewId(): number {
    return ++this.viewID;
  }
}

