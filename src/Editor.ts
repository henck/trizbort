import { App } from './App'
import { Dispatcher, Subscriber } from './Dispatcher'
import { AppEvent, MouseMode, ConnectorHandle, Direction, ConnectorType, Values } from './enums'
import { Grid } from "./Grid"
import { Canvas } from './drawing/canvas'
import { Block, Box, Note, Connector, Room, Model } from './models'
import { ViewFactory, View, BlockView, BoxView, ConnectorView, NoteView, RoomView } from './views'
import { MapJSON } from './io/mapJSON'
import { IdGuide, showTooltip, hideTooltip, Window } from './controls'
import { Rect } from './util/Rect'
import { validateMap } from './util/MapValidation'
import { connectorBounds, connectorMiddle, vertexInsertIndex } from './util/ConnectorGeometry'
import { MenuPanel } from './panels'

export class Editor implements Subscriber {
  private mainCanvas: Canvas;
  private bgCanvas: Canvas;
  private grid: Grid = new Grid();
  private views: View[];
  private hover: View = null;
  private hitTestHtmlCanvas: HTMLCanvasElement;
  private hitTestCanvas: Canvas;
  private roomHandle: Direction;
  private connectorHandle: ConnectorHandle;
  // Bend of the selected connector being dragged (MouseMode.MoveVertex).
  private vertexIndex: number;
  // Room connector handle that the dragged connector end is docked to, if any.
  private connectTarget: { view: RoomView, dir: Direction } = null;
  // Autosave: pending save timer, and the map as last saved to local storage.
  private static readonly SAVE_DELAY_MS = 1000;
  private saveTimer: number = null;
  private lastSavedJSON: string = null;
  // Version of the map saved by another tab, while the user is asked whether
  // to load it (see onMapSavedElsewhere); otherwise null.
  private otherTabJSON: string = null;
  // Room connector handle that a mouse press would start a new connector
  // from (nothing selected, mouse near the handle), if any.
  private grabTarget: { view: RoomView, dir: Direction } = null;
  // A selected view that was Ctrl+clicked. It is unselected on mouse-up,
  // unless the mouse moved, so that Ctrl+drag still moves the selection.
  private ctrlClickedView: View = null;
  private copy: Array<Model> = new Array<Model>();
  private ctrlZoom: HTMLInputElement;
  private ctrlSearch: HTMLInputElement;
  private ctrlSearchCount: HTMLElement;
  private lastSearchRoom: Room = null;
  // Validation mode: problems on the map are shown in red, connectors are
  // drawn on top of rooms, and the problems are listed in a panel.
  private validationMode = false;
  private validationPanel: HTMLElement;
  private validationIssuesKey: string = null;

  // Scrollbar elements
  private scrollbarH: HTMLElement;
  private scrollbarV: HTMLElement;
  private scrollbarThumbH: HTMLElement;
  private scrollbarThumbV: HTMLElement;
  private scrollbarDragging: 'h' | 'v' | null = null;
  private scrollbarDragStart: number = 0;
  private scrollbarDragOrigin: number = 0;

  // Track help system state:
  private roomsPlaced: number = 0;

  // Scroll/drag:
  private mouseX: number = -100;
  private mouseY: number = -100;
  private selectPosX: number;
  // Was Ctrl held when the area selection started? Then the area adds to
  // the existing selection instead of replacing it.
  private selectAdds = false;
  // Points of the lasso being drawn (Shift+drag on empty map), in world
  // coordinates, or null when the area selection is a box.
  private lassoPoints: { x: number, y: number }[] = null;
  private selectPosY: number;
  private scrollOffsetX: number;
  private scrollOffsetY: number;
  private scrollOriginX: number;
  private scrollOriginY: number;
  // Mouse mode to return to when panning ends, so that panning does not
  // cancel an add-room/note/block mode chosen in the tool panel.
  private modeBeforeScroll: MouseMode = MouseMode.None;
  private dragOriginX: number = 0
  private dragOriginY: number = 0;

  private refreshAll     = true;
  private resfreshAlways = false;

  constructor() {
    Dispatcher.subscribe(this);

    // Access the main canvas:
    this.mainCanvas = new Canvas(App.mainHTMLCanvas);

    // Access the background canvas:
    this.bgCanvas = new Canvas(App.bgHTMLCanvas);

    // Access the 1x1 hittest canvas:
    this.hitTestHtmlCanvas = <HTMLCanvasElement> document.getElementById('hittest');
    this.hitTestCanvas = new Canvas(this.hitTestHtmlCanvas);

    this.views = new Array();

    // Global event listeners:
    window.addEventListener('resize', () => { this.resize(); } );    
    // Save the map in local storage whenever the page is hidden: tab closed or
    // switched, window minimized, browser quit, app backgrounded on mobile.
    // Browsers no longer reliably fire 'unload' (Chrome is phasing it out),
    // and a hidden page may be discarded without any further events, so this
    // is the last dependable moment. 'pagehide' is a fallback for browsers
    // that skip visibilitychange when the page is closed.
    document.addEventListener('visibilitychange', () => {
      if(document.visibilityState === 'hidden') this.saveToLocalStorage();
    });
    window.addEventListener('pagehide', () => { this.saveToLocalStorage(); } );
    // Also save shortly after the user changes something, so that work
    // survives a crashed tab. Every edit ends in one of these events (or in
    // a Dispatcher event, see notify); saving waits for a pause in them.
    ['pointerup', 'keyup', 'input', 'change'].forEach((type) => {
      document.addEventListener(type, () => { this.scheduleSave(); }, true);
    });
    // Another tab saved the map: keep this tab in step (see onMapSavedElsewhere).
    window.addEventListener('storage', (e: StorageEvent) => {
      if(e.key === 'map' && e.newValue !== null) this.onMapSavedElsewhere(e.newValue);
    });

    // Canvas event listeners:
    App.mainHTMLCanvas.addEventListener('mousedown', (e:MouseEvent) => { this.canvasMouseDown(e) } );
    App.mainHTMLCanvas.addEventListener('mouseup', (e:MouseEvent) => { this.canvasMouseUp(e) } );
    App.mainHTMLCanvas.addEventListener('mousemove', (e:MouseEvent) => { this.canvasMouseMove(e) } );
    App.mainHTMLCanvas.addEventListener('wheel', (e:WheelEvent) => { this.canvasMouseWheel(e) }, { passive: false });    
    App.mainHTMLCanvas.addEventListener('dblclick', (e:MouseEvent) => { this.canvasMouseDoubleClick(e)} );
    App.mainHTMLCanvas.addEventListener('contextmenu', (e:MouseEvent) => { this.canvasContextMenu(e)} );

    // Status bar event listeners:
    document.getElementById('control-help').addEventListener('click', () => { MenuPanel.actionHelp(); });
    document.getElementById('control-center').addEventListener('click', () => { this.cmdCenterView(); });
    document.getElementById('control-zoomin').addEventListener('click', () => { this.cmdZoomIn(); });
    document.getElementById('control-zoomout').addEventListener('click', () => { this.cmdZoomOut(); });
    this.ctrlZoom = <HTMLInputElement> document.getElementById('control-zoom');
    this.ctrlZoom.addEventListener('change', () => { this.cmdZoom(); });
    this.updateZoomPercentage();

    // Setup fancy tooltips for status bar buttons (appear above since bar is at bottom)
    this.setupStatusTooltip('control-help', 'Help');
    this.setupStatusTooltip('control-center', 'Center map');
    this.setupStatusTooltip('control-zoomin', 'Zoom in');
    this.setupStatusTooltip('control-zoomout', 'Zoom out');
    this.setupSearch();
    this.setupValidation();

    // Initialize scrollbars
    this.scrollbarH = document.getElementById('scrollbar-h');
    this.scrollbarV = document.getElementById('scrollbar-v');
    this.scrollbarThumbH = this.scrollbarH.querySelector('.scrollbar-thumb');
    this.scrollbarThumbV = this.scrollbarV.querySelector('.scrollbar-thumb');
    this.setupScrollbars();
    App.mainHTMLCanvas.addEventListener('keydown', (e: KeyboardEvent) => { this.keyDown(e); });
    document.body.addEventListener('copy', (e: KeyboardEvent) => {
      this.cmdCopySelection();
    });
    /* document.body.addEventListener('paste', (e: ClipboardEvent) => {
      this.cmdPaste();
    }); */

    this.resize();

    // Load saved map, if there is one in local storage:
    this.loadSavedMap();

    // Load demo map, if one was passed as a URL parameter:
    this.loadDemoMap();    

    this.refresh(true);
  }

  refresh(all = false) {
    // Keep refreshAll true if already set - prevents race condition where
    // a mouse event overwrites a pending full refresh (e.g., during zoom)
    this.refreshAll = this.refreshAll || all;
    window.requestAnimationFrame(this.render);
  }

  keyDown(e: KeyboardEvent) {
    if(!e.ctrlKey && !e.metaKey && !e.shiftKey) {
      switch(e.key) {
        case 'Escape': this.cmdUnselectAll(); break;
        case 'Delete': this.cmdDelete(); break;
        case 'Backspace': this.cmdDelete(); break;
        case 'Insert': this.cmdCenterView(); break;
        case '+': this.cmdZoomIn(); break;
        case '-': this.cmdZoomOut(); break;
        case '0': this.cmdZoomNormal(); break;
        case 'v': case 'V': this.cmdToggleValidation(); break;
        case 'Enter': // Enter/F2 calls up room/connector/note panel
        case 'F2':
          this.cmdShowPanel();
          break;
        case 'ArrowRight': this.moveCenter(1, 0); break;
        case 'ArrowLeft':  this.moveCenter(-1, 0); break;
        case 'ArrowUp':    this.moveCenter(0, -1); break;
        case 'ArrowDown':  this.moveCenter(0, 1); break;
        case 'PageUp':     this.moveCenter(1, -1); break;
        case 'PageDown':   this.moveCenter(1, 1); break;
        case 'End':        this.moveCenter(-1, 1); break;
        case 'Home':       this.moveCenter(-1, -1); break;
      }
    }

    if(e.ctrlKey || e.metaKey) {
      switch(e.key) {
        case '1': this.cmdAddRoom(); break;
        case '2': this.cmdAddNote(); break;
        case '3': this.cmdAddBlock(); break;
        case '7': this.cmdToggleOneWay(); break;
        case '8': this.cmdReverseConnector(); break;
        case '9': this.cmdToggleDarkness(); break;
        case 'a': this.cmdSelectAll(); break;
        case 'c': this.cmdCopySelection(); break;
        case 'v': this.cmdPaste(); break;
        case 'z':
          App.undo();
          break;
      }
    }

    if(e.shiftKey) {
      switch(e.key) {
        // Arrow keys create new room in direction, if there isn't a room connection
        // in that direction already.
        case 'ArrowRight': case '^': case '6': this.cmdNewRoomInDir(Direction.E); break;
        case 'ArrowLeft': case '$': case '4':  this.cmdNewRoomInDir(Direction.W); break;
        case 'ArrowUp': case '*': case '8':    this.cmdNewRoomInDir(Direction.N); break;
        case 'ArrowDown': case '@': case '2':  this.cmdNewRoomInDir(Direction.S); break;
        case 'PageUp': case '(': case '9':     this.cmdNewRoomInDir(Direction.NE); break;
        case 'PageDown': case '#': case '3':   this.cmdNewRoomInDir(Direction.SE); break;
        case 'End': case '!': case '1':        this.cmdNewRoomInDir(Direction.SW); break;
        case 'Home': case '&': case '7':       this.cmdNewRoomInDir(Direction.NW); break;
        case 'U': case 'u':                    this.cmdNewRoomInType(ConnectorType.Up); break;
        case 'D': case 'd':                    this.cmdNewRoomInType(ConnectorType.Down); break;
        case 'Enter':      this.cmdCenterView(); break;
      }
    }

    e.preventDefault();
  }

  notify(event: AppEvent, model: Model) {
    // Any app event may follow a change to the map (loading, undo, deleting...).
    this.scheduleSave();
    if(event == AppEvent.Delete) {
      App.selection.clear();
      for(let i = 0; i < this.views.length; i++) {
        if(this.views[i].getModel() == model) {
          this.views.splice(i, 1);
          break;
        }
      }
      this.refresh(true);
    }
    if(event == AppEvent.Replace) {
      // Title and author may differ in the replacing map.
      App.header.title = App.map.title;
      App.header.content = App.author(App.map.author);
    }
    if(event == AppEvent.Refresh || event == AppEvent.Replace) {
      // Get currently selected model IDs, in order to preserve selection
      // after refresh.
      let selectedIDs = App.selection.get().map((v) => v.getModel().id);
      // Clear selection (cannot keep because View instances will change)
      App.selection.unselectAll();
      // Delete all views
      this.views.length = 0;
      // For each model, create a new view and select it if model
      // was previously selected.
      App.map.elements.forEach((model) => {
        let view = ViewFactory.create(model);
        if(selectedIDs.includes(model.id)) App.selection.add([view]);
        this.views.push(view);
      });
      this.refresh(true);
    }
    if(event == AppEvent.Redraw) {
      this.refresh(true);
    }
    if(event == AppEvent.Load) {
      App.selection.unselectAll();
      this.views.length = 0;
      App.map.elements.forEach((model) => {
        this.views.push(ViewFactory.create(model));
      });
      this.cmdFitView();
      App.header.title = App.map.title;
      App.header.content = App.author(App.map.author);
    }    
  }  

  getParameterByName(name: string) {
    let url = window.location.href;
    name = name.replace(/[\[\]]/g, '\\$&');
    let regex = new RegExp('[?&]' + name + '(=([^&#]*)|&|#|$)');
    let results = regex.exec(url);
    if (!results) return null;
    if (!results[2]) return '';
    return decodeURIComponent(results[2].replace(/\+/g, ' '));
  }

  //
  // Fetch a remote file from a path, then call a callback
  // with the files string contents.
  //
  fetchFile(path: string, callback: (data:string) => void ) {
    let httpRequest = new XMLHttpRequest();
    httpRequest.onreadystatechange = function() {
        if (httpRequest.readyState === 4) {
            if (httpRequest.status === 200) {
                let data: string = httpRequest.responseText;
                if (callback) callback(data);
            }
        }
    };
    httpRequest.open('GET', path);
    httpRequest.send(); 
  }  

  loadSavedMap() {
    // Load local storage map, if any:
    let savedJSON = localStorage.getItem('map');
    if(savedJSON) {
      try {
        App.map = MapJSON.load(savedJSON);
        // This is what local storage holds: no need to save it until it changes.
        this.lastSavedJSON = MapJSON.save(App.map);
        Dispatcher.notify(AppEvent.Load, null);
      } catch (error) {
      }
    } else {
      // Nothing saved yet: the empty map counts as saved, so that this tab
      // takes over a map another tab saves, as long as nothing was drawn here.
      this.lastSavedJSON = MapJSON.save(App.map);
    }
  }

  loadDemoMap() {
    // The demo map to load can be specified as a URL argument,
    // i.e. trizbort.io/?map=http://maps.com/zork.json
    // If nothing is specified, then no wap will be loaded.
    let mapURL = this.getParameterByName('map');
    if(mapURL) this.fetchFile(mapURL, (data) => {
      App.map = MapJSON.load(data);
      // Broadcast that we've loaded a new map:
      Dispatcher.notify(AppEvent.Load, null);        
    });
  }

  clear() {
    if((this.refreshAll) || (this.resfreshAlways)) {
      this.bgCanvas
        .fillStyle(App.map.settings.grid.background)
        .fillRect(0, 0, App.bgHTMLCanvas.offsetWidth, App.bgHTMLCanvas.offsetHeight);
      this.grid.draw(App.bgHTMLCanvas, this.bgCanvas);
      this.mainCanvas.clearRect(0, 0, App.mainHTMLCanvas.width, App.mainHTMLCanvas.height);
      //this.views.forEach((v: View) => v.clear(this.mainCanvas));
    }
  }

  get selX(): number {
    return Math.min(this.mouseX, this.selectPosX);
  }

  get selY(): number {
    return Math.min(this.mouseY, this.selectPosY);
  }

  get selW(): number {
    return Math.abs(this.mouseX - this.selectPosX);
  }

  get selH(): number {
    return Math.abs(this.mouseY - this.selectPosY);
  }

  drawSelectionArea() {
    // Lasso: the freehand outline, closed back to its start.
    if(this.lassoPoints) {
      this.mainCanvas
        .strokeStyle(Values.COLOR_SELECTION_LINE)
        .fillStyle(Values.COLOR_SELECTION_AREA)
        .beginPath()
        .moveTo(this.lassoPoints[0].x, this.lassoPoints[0].y);
      for(let i = 1; i < this.lassoPoints.length; i++) {
        this.mainCanvas.lineTo(this.lassoPoints[i].x, this.lassoPoints[i].y);
      }
      this.mainCanvas.closePath().fill().stroke();
      return;
    }

    this.mainCanvas
      .strokeStyle(Values.COLOR_SELECTION_LINE)
      .fillStyle(Values.COLOR_SELECTION_AREA)
      .fillRect(this.selX, this.selY, this.selW, this.selH)
      .strokeRect(this.selX, this.selY, this.selW, this.selH);
  }

  // Is (x, y) inside the polygon? Even-odd ray casting: for a lasso that
  // crosses itself (a figure eight), both loops count as inside. Fewer than
  // 3 points enclose nothing.
  private static isPointInPolygon(x: number, y: number, points: { x: number, y: number }[]): boolean {
    if(points.length < 3) return false;
    let inside = false;
    for(let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[i], b = points[j];
      if((a.y > y) != (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  private renderView(view: View) {
    if((!this.resfreshAlways) && (view.getModel().isDirty || this.refreshAll)) {
      let rect: Rect;
      let didSave = false;

      //clearing the view and restoring the back area
      if(!this.refreshAll) {
        rect = view.clear(this.mainCanvas);
        if(rect) {
          this.mainCanvas.save();
          didSave = true;
          let reg = new Path2D();
          reg.rect(rect.x, rect.y, rect.width, rect.height);
          this.mainCanvas.clip(reg);
          //console.log('Clearing view', view);

          // Redraw in visual order: Blocks, Connectors, Rooms/Notes
          // Blocks behind (z-order)
          this.views.forEach((v: View) => {
            if((v != view) && (v instanceof BlockView)){
              let isBack = v.getModel().isBackwardOf(view.getModel());
              let isIn = view.isIn(v.getModel().x, v.getModel().y, v.getModel().width, v.getModel().height);
              if(isBack && (isIn || v.isIn(rect.x, rect.y, rect.width, rect.height))) v.draw(this.mainCanvas, false);
            }
          });
          // Connectors: always behind rooms, use z-order for connector-to-connector
          this.views.forEach((v: View) => {
            if((v != view) && (v instanceof ConnectorView)) {
              let isBack = v.getModel().isBackwardOf(view.getModel());
              // If current view is a room/note, connectors are always behind; otherwise check z-order
              let shouldDraw = (view instanceof RoomView || view instanceof NoteView) ? true : isBack;
              if(shouldDraw && v.isIn(rect.x, rect.y, rect.width, rect.height)) v.draw(this.mainCanvas, false);
            }
          });
          // Rooms/Notes behind (z-order)
          this.views.forEach((v: View) => {
            if((v != view) && ((v instanceof RoomView)||(v instanceof NoteView))) {
              let isBack = v.getModel().isBackwardOf(view.getModel());
              let isIn = view.isIn(v.getModel().x, v.getModel().y, v.getModel().width, v.getModel().height);
              if(isBack && (isIn || v.isIn(rect.x, rect.y, rect.width, rect.height))) v.draw(this.mainCanvas, false);
            }
          });
        }
      }
      view.draw(this.mainCanvas, this.hover == view && App.mouseMode != MouseMode.Select);
      view.getModel().setClean();

      // rendering all views 'isIn' in current view if not refreshAll
      if(!this.refreshAll) {
        let r = rect || ((view instanceof BoxView)? new Rect(view.getModel().x, view.getModel().y, view.getModel().x + view.getModel().width, view.getModel().y + view.getModel().height) : undefined);

        if(r) {
          // Redraw in visual order: Blocks, Connectors, Rooms/Notes
          // Blocks in front (z-order)
          this.views.forEach((v: View) => {
            if((v != view) && (v instanceof BlockView) && v.isIn(r.x, r.y, r.width, r.height) && view.getModel().isBackwardOf(v.getModel())) v.draw(this.mainCanvas, false);
          });
          // Connectors in front (z-order, but never in front of rooms)
          this.views.forEach((v: View) => {
            if((v != view) && (v instanceof ConnectorView) && v.isIn(r.x, r.y, r.width, r.height)) {
              // Only draw connectors in front if current view is not a room/note
              if(!(view instanceof RoomView || view instanceof NoteView)) {
                if(view.getModel().isBackwardOf(v.getModel())) v.draw(this.mainCanvas, false);
              }
            }
          });
          // Rooms/Notes: always in front of connectors, use z-order for room-to-room
          this.views.forEach((v: View) => {
            if((v != view) && ((v instanceof RoomView)||(v instanceof NoteView)) && v.isIn(r.x, r.y, r.width, r.height)) {
              // If current view is a connector, rooms are always in front; otherwise check z-order
              let shouldDraw = (view instanceof ConnectorView) ? true : view.getModel().isBackwardOf(v.getModel());
              if(shouldDraw) v.draw(this.mainCanvas, false);
            }
          });
        }

        // Only restore if save was called (rect was defined)
        if(didSave) {
          this.mainCanvas.restore();
        }
        //this.renderViews(view);
      }
    }
    else if(this.resfreshAlways)
      view.draw(this.mainCanvas, this.hover == view && App.mouseMode != MouseMode.Select);
  }

  private renderViews(excludedView: View = undefined) {
    // Draw all blocks:
    this.views.forEach((view: View) => {
      if(view instanceof BlockView && (view != excludedView)) {
        this.renderView(view);
      }
    });

    // Draw all connectors (under rooms so rooms appear on top):
    const renderConnectors = () => {
      this.views.forEach((view: View) => {
        if(view instanceof ConnectorView && (view != excludedView)) {
          this.renderView(view);
        }
      });
    };
    // In validation mode, connectors are drawn on top of rooms instead
    // ("X-ray"), so that a connector running behind a room shows.
    if(!this.validationMode) renderConnectors();

    // Draw all rooms and notes:
    this.views.forEach((view: View) => {
      if((view instanceof RoomView || view instanceof NoteView) && (view != excludedView)) {
        this.renderView(view);
      }
    });

    if(this.validationMode) renderConnectors();
  }

  render = () => {
    // Validation mode redraws everything, since a change anywhere may add or
    // remove a problem elsewhere (e.g. moving a room onto a connector).
    if(this.validationMode) {
      App.validation = validateMap(App.map);
      this.refreshAll = true;
      this.updateValidationPanel();
    } else {
      App.validation = null;
    }

    this.mainCanvas.save();
    this.bgCanvas.save();

    // Clear the scene and draw the grid:
    this.clear();
    
    // Translate/scale the entire canvas to conform to world coordinates:
    this.bgCanvas.translate(Math.floor(App.bgHTMLCanvas.offsetWidth / 2) + App.centerX, Math.floor(App.bgHTMLCanvas.offsetHeight / 2) + App.centerY);
    this.bgCanvas.scale(App.zoom, App.zoom);
    this.mainCanvas.translate(Math.floor(App.mainHTMLCanvas.offsetWidth / 2) + App.centerX, Math.floor(App.mainHTMLCanvas.offsetHeight / 2) + App.centerY);
    this.mainCanvas.scale(App.zoom, App.zoom);

    // Draw all views:
    this.renderViews();

    // Draw all handles:
    this.views.forEach((view: View) => {
      // While connecting, show the handles of the room the connector end is
      // docked to, with the docked handle highlighted (handles highlight
      // under the mouse position, so pass the handle's position instead).
      if(App.mouseMode == MouseMode.Connect && this.connectTarget && this.connectTarget.view == view) {
        let { x, y } = this.connectTarget.view.room.directionToPos(this.connectTarget.dir, false);
        view.drawHandles(this.mainCanvas, x, y, 0, true);
        return;
      }
      // Likewise for the handle a mouse press would start a connector from.
      if(App.mouseMode == MouseMode.None && this.grabTarget && this.grabTarget.view == view) {
        let { x, y } = this.grabTarget.view.room.directionToPos(this.grabTarget.dir, false);
        view.drawHandles(this.mainCanvas, x, y, 0, true);
        return;
      }
      view.drawHandles(this.mainCanvas, this.mouseX, this.mouseY, App.mouseMode == MouseMode.Connect ? 0 : App.selection.size(), this.hover == view && App.mouseMode != MouseMode.Select);
    });

    if(App.mouseMode == MouseMode.Select) {
      this.drawSelectionArea();
    }

    this.mainCanvas.restore();
    this.bgCanvas.restore();

    // Update scrollbars based on content and viewport
    this.updateScrollbars();

    // Reset refreshAll after render completes so future events can use dirty-region rendering
    this.refreshAll = false;

    //window.requestAnimationFrame(this.render);
  }

  hitTest(x: number, y: number, view: View): boolean {
    this.hitTestCanvas
      .save()
      .clearRect(0, 0, 1, 1)      // Clear the hit test canvas.
      .scale(App.zoom, App.zoom)  // Scale the canvas to the current zoom level
      .translate(-x, -y);         // Translate canvas to match world mouse coordinates
    
    // Draw the view:
    view.drawSimple(this.hitTestCanvas, this.hover == view);

    this.hitTestCanvas.restore();
    
    // See if the canvas contains a non-transparent pixel.
    let myImageData = this.hitTestCanvas.getImageData(0, 0, 1, 1);
    return myImageData.data[3] > 0;
  }

  resize() {
    App.mainHTMLCanvas.setAttribute('width', App.mainHTMLCanvas.offsetWidth.toString());
    App.mainHTMLCanvas.setAttribute('height', App.mainHTMLCanvas.offsetHeight.toString());    
    App.bgHTMLCanvas.setAttribute('width', App.bgHTMLCanvas.offsetWidth.toString());
    App.bgHTMLCanvas.setAttribute('height', App.bgHTMLCanvas.offsetHeight.toString());    
    Dispatcher.notify(AppEvent.Refresh, null);
  }

  //
  // Confirm that the user wants to leave when the page is about to be closed.
  // See: https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event?redirectlocale=en-US&redirectslug=DOM%2FMozilla_event_reference%2Fbeforeunload
  // 
  // Note: We don't do this any more, since the current map is saved in local
  // storage whenever the page is hidden.
  /* 
  beforeunload(e: Event) {
    let confirmationMessage = 'You will lose all unsaved changes. Proceed?';
    ((e || window.event).returnValue as any) = confirmationMessage; // Gecko + IE
    return confirmationMessage;                                     // Webkit, Safari, Chrome
  } */

  //
  // Save map in local storage, if it changed since it was last saved (or
  // loaded) here. Called shortly after edits (scheduleSave) and when the
  // page is hidden; restored on the next visit by loadSavedMap(). Skipping
  // unchanged maps also keeps an idle tab from overwriting what another
  // tab saved.
  //
  saveToLocalStorage() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    // While the user decides between this tab's and another tab's version,
    // write nothing.
    if(this.otherTabJSON !== null) return;
    let json:string = MapJSON.save(App.map);
    if(json === this.lastSavedJSON) return;
    try {
      localStorage.setItem('map', json);
      this.lastSavedJSON = json;
    } catch(error) {
      console.warn('Could not save map to local storage', error);
    }
  }

  //
  // Another tab saved a version of the map. If this tab has no unsaved
  // changes, it switches to that version, so that its next save will not
  // overwrite the other tab's work. If it does have unsaved changes (made
  // in the last moment, as saving follows changes closely), the user
  // chooses which version to keep.
  //
  private onMapSavedElsewhere(json: string) {
    if(json === this.lastSavedJSON) return;
    // Already asking? Then only remember the newest version.
    if(this.otherTabJSON !== null) {
      this.otherTabJSON = json;
      return;
    }
    // (A pending save timer is no sign of changes: any input event starts it.)
    let unsaved = MapJSON.save(App.map) !== this.lastSavedJSON;
    if(!unsaved) {
      this.replaceMap(json);
      return;
    }
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.otherTabJSON = json;
    new Window('Map changed in another tab',
      'This map was just changed in another tab, while this tab has changes that are not saved yet. Load the other tab\'s version? Choose Cancel to keep this tab\'s version instead, replacing the other tab\'s changes.',
      () => {
        let other = this.otherTabJSON;
        this.otherTabJSON = null;
        this.replaceMap(other);
      },
      () => {
        this.otherTabJSON = null;
        // Save this tab's version, even if it matches what this tab last saved.
        this.lastSavedJSON = null;
        this.saveToLocalStorage();
      });
  }

  // Switch to a version of the map saved by another tab, keeping the view.
  private replaceMap(json: string) {
    // Element IDs need not match between tabs, so do not carry the selection over.
    App.selection.unselectAll();
    App.map = MapJSON.load(json);
    this.lastSavedJSON = MapJSON.save(App.map);
    // This tab's undo history would undo the other tab's changes.
    App.undoStack.length = 0;
    Dispatcher.notify(AppEvent.Replace, null);
  }

  // Save the map once the user has paused for a moment.
  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => { this.saveToLocalStorage(); }, Editor.SAVE_DELAY_MS);
  }

  //
  // Find the coordinates of an HTML element relative to the top-left
  // corner of the document.
  //
  findObjCoordinates(obj: any) {
    let curleft = 0;
    let curtop = 0;
    if (obj.offsetParent) {
      do {
        curleft += obj.offsetLeft;
        curtop += obj.offsetTop;
      } while (obj = obj.offsetParent);
    }
    return {
      x : curleft,
      y : curtop
    };    
  }

  //
  // Find canvas mouse coordinates, taking into 
  // account scrolling and zooming.
  // 
  findMouseCoordinates(e: MouseEvent) {
    let { x, y } = this.findObjCoordinates(App.mainHTMLCanvas);
    const dpr = App.devicePixelRatio;
    const result = {
      x: Math.floor((e.clientX - x - App.mainHTMLCanvas.offsetWidth / 2 / dpr - App.centerX / dpr) / App.zoom),
      y: Math.floor((e.clientY - y - App.mainHTMLCanvas.offsetHeight / 2 / dpr - App.centerY / dpr) / App.zoom)
    };
    return result;
  }

  findViewByCoordinates(x: number, y: number) {
    // Non-blocks first:
    for(let i = 0; i < this.views.length; i++) {
      if(!(this.views[i] instanceof BlockView)) {
        if(this.hitTest(x, y, this.views[i])) return this.views[i];
      }
    }
    // Blocks next:
    for(let i = 0; i < this.views.length; i++) {
      if(this.views[i] instanceof BlockView) {
        if(this.hitTest(x, y, this.views[i])) return this.views[i];
      }
    }    
    return undefined;
  }

  canvasMouseDoubleClick(e: MouseEvent) {
    // See if a view was doubleclicked. If not, do nothing.
    let { x, y } = this.findMouseCoordinates(e);
    let view = this.findViewByCoordinates(x, y);
    if(view === undefined) return;

    // Select the view.
    App.selection.unselectAll();
    App.selection.add([view]);
    view.select();

    // Some HTML may be selected by the double-click. Try to unselect it.
    window.getSelection().removeAllRanges();

    // Call up the view's panel.
    this.cmdShowPanel();
  }

  // Prevent context menu appearing on right mouse up.
  canvasContextMenu(e: MouseEvent) {
    e.preventDefault();
  }

  canvasMouseDown(e: MouseEvent) {
    // - Are we over a resize handle?
    //   - MODE: RESIZE
    // - Are we over a connector handle?
    //   - MODE: CONNECT
    // - Are we over any view?.
    //   - Make view selected (ctrl applies)
    //   - MODE: DRAG
    // - Are we not over any view?
    //   - Unselect all views
    //   - MODE: SELECT
    // --------------------------------

    let { x, y } = this.findMouseCoordinates(e);

    // Mouse wheel OR right mouse button pressed. Start scrolling.
    if(e.which == 2 || e.which == 3) {
      this.modeBeforeScroll = App.mouseMode;
      App.mouseMode = MouseMode.Scroll;
      this.scrollOffsetX = e.clientX;
      this.scrollOffsetY = e.clientY;
      this.scrollOriginX = App.centerX;
      this.scrollOriginY = App.centerY;
      App.mainHTMLCanvas.style.cursor = 'move';
      return;
    }    

    if(App.mouseMode == MouseMode.AddRoom) {
      this.cmdAddRoom();
      Dispatcher.notify(AppEvent.Added, null);
      return;
    }

    if(App.mouseMode == MouseMode.AddNote) {
      this.cmdAddNote();
      Dispatcher.notify(AppEvent.Added, null);
      return;
    }

    if(App.mouseMode == MouseMode.AddBlock) {
      this.cmdAddBlock();
      Dispatcher.notify(AppEvent.Added, null);
      return;
    }

    // Nothing selected and near a Room connector handle? Start a new
    // connector from it. Checked first, because the handle may lie just
    // outside the room, where no view is under the cursor.
    let grab = e.ctrlKey ? null : this.findGrabTarget(x, y);
    this.setGrabTarget(null);
    if(grab) {
      App.pushUndo();
      App.mouseMode = MouseMode.Connect;
      let connector = new Connector(App.map.settings);
      App.map.add(connector);
      connector.dockStart = grab.view.room;
      connector.startDir = grab.dir;
      connector.endDir = grab.dir;
      connector.endX = x;
      connector.endY = y;
      let v = ViewFactory.create(connector);
      this.views.push(v);
      App.selection.add([v]);
      this.connectorHandle = ConnectorHandle.End; // End is being dragged.
      App.mainHTMLCanvas.style.cursor = 'crosshair';
      this.refresh();
      return;
    }

    // A single connector selected and over one of its bends? Shift+click
    // removes the bend; otherwise, start dragging it. (Checked before the
    // view under the cursor, as a bend may lie on top of a room.)
    const selectedConnector = App.selection.isSingle() && App.selection.first() instanceof ConnectorView ? App.selection.first() as ConnectorView : null;
    const vertex = selectedConnector && !e.ctrlKey ? selectedConnector.findVertexHandle(x, y) : -1;
    if(vertex >= 0) {
      App.pushUndo();
      if(e.shiftKey) {
        selectedConnector.connector.removeVertex(vertex);
      } else {
        this.startVertexDrag(vertex);
      }
      this.refresh(true);
      return;
    }

    // Is the cursor over a view?
    let view = this.findViewByCoordinates(x, y);

    // Shift+click on a connector adds a bend there, and starts dragging it.
    if(view instanceof ConnectorView && e.shiftKey && !e.ctrlKey && view.isConnectorHandle(x, y) === undefined) {
      App.pushUndo();
      App.selection.select(view);
      const index = vertexInsertIndex(view.connector, x, y);
      const p = this.snapVertex(view.connector, index, x, y, true);
      view.connector.addVertex(index, p.x, p.y);
      this.startVertexDrag(index);
      this.refresh(true);
      return;
    }

    // No view clicked? Then unselect all unless CTRL is pressed.
    // Also enter Select mode.
    if(view === undefined) {
      if(!e.ctrlKey) App.selection.unselectAll();
      this.selectAdds = e.ctrlKey;
      // Shift+drag draws a lasso instead of a box.
      this.lassoPoints = e.shiftKey ? [{ x, y }] : null;
      App.mouseMode = MouseMode.Select;
      this.selectPosX = x;
      this.selectPosY = y;
      this.refresh(true);
    }

    // One connector selected and over a connector handle?
    else if(App.selection.isSingle() && App.selection.first() instanceof ConnectorView && (App.selection.first() as ConnectorView).isConnectorHandle(x, y) !== undefined){
      App.pushUndo();
      App.mouseMode = MouseMode.Connect;
      this.connectorHandle = (App.selection.first() as ConnectorView).isConnectorHandle(x, y);
      App.mainHTMLCanvas.style.cursor = 'crosshair';
      this.refresh();
    }

    // One Room/Note selected and over a resize handle?
    else if(view instanceof BoxView && App.selection.isSingle() && App.selection.first() == view && view.isResizeHandle(x, y) !== undefined) {
      App.pushUndo();
      App.mouseMode = MouseMode.Resize;
      this.roomHandle = view.isResizeHandle(x,y);
      view.save();
      App.mainHTMLCanvas.style.cursor = Direction.toCursor(this.roomHandle);
      this.refresh();
    }

    // View clicked? Then add to selection if CTRL is pressed, or
    // replace selection if CTRL not pressed.
    else {
      if(e.ctrlKey) {
        if(!view.isSelected()) {
          App.selection.add([view]);
        } else {
          this.ctrlClickedView = view;
        }
      } else if(!view.isSelected()) {
        App.selection.select(view);
      }
      this.refresh(true);  
      // Turn on drag mode:
      App.mainHTMLCanvas.style.cursor = 'pointer';
      App.pushUndo();
      App.mouseMode = MouseMode.Drag;
      this.dragOriginX = x;
      this.dragOriginY = y;
      App.selection.get().forEach(view => {  
        if(view instanceof BoxView || view instanceof ConnectorView) {
          view.save();
        }
      });    
    }
  }

  // Snap a bend to the grid, then line it up with the points before and after
  // it (a stalk end or another bend) when it is within a few screen pixels of
  // their x or y, so that right angles are easy to make. With `inserting`,
  // the bend is not in the connector yet and goes before bend `index`.
  private snapVertex(connector: Connector, index: number, x: number, y: number, inserting = false): { x: number, y: number } {
    const middle = connectorMiddle(connector);
    // middle[0] is the start, middle[i + 1] is bend i.
    const before = middle[index];
    const after = middle[inserting ? index + 1 : index + 2];
    let sx = Grid.snapNearest(x), sy = Grid.snapNearest(y);
    const range = Values.DIMEN_VERTEX_ALIGN / App.zoom;
    for(const p of [before, after]) {
      if(!p) continue;
      if(Math.abs(x - p.x) <= range) sx = p.x;
      if(Math.abs(y - p.y) <= range) sy = p.y;
    }
    return { x: sx, y: sy };
  }

  private startVertexDrag(index: number) {
    App.mouseMode = MouseMode.MoveVertex;
    this.vertexIndex = index;
    App.mainHTMLCanvas.style.cursor = 'move';
  }

  canvasMouseMove(e: MouseEvent) {
    // MODE: NONE
    //   - Are we over any view where there is a selection?
    //     - Do nothing
    //   - Are over any view while there is NO selection?
    //     - Turn that view into hover mode.
    //       This means drawing handles
    //       Are we over a handle? Highlight it in draw
    //   - Are we NOT over any view?
    //     - Turn hover mode off for all views.
    //
    // MODE: SELECT
    //   - Draw selection area
    //
    // MODE: DRAG
    //   - Drag views
    //
    // MODE: RESIZE
    //   - Resize room
    //
    // MODE: CONNECT
    //   - Create connection
    // 
    // --------------------------------

    // Hide the room popup if we're dragging/resizing:
    if(App.mouseMode != MouseMode.None) {
      Dispatcher.notify(AppEvent.MouseMove, null);
    }

    // Find world coordinates of mouse:
    let { x, y } = this.findMouseCoordinates(e);
    this.mouseX = x;
    this.mouseY = y;

    // Update which view is currently hovered over:
    // (but not while scrolling, that slows things down).
    let view = undefined;
    if(App.mouseMode != MouseMode.Scroll) {
      view = this.findViewByCoordinates(x, y);
      App.mainHTMLCanvas.style.cursor = (view? 'pointer': 'default');
      if(view && view != this.hover) {
        if(this.hover && this.hover.movingSelectable) this.hover.getModel().setDirty();
        if(view.movingSelectable) view.getModel().setDirty();
        this.hover = view;
        this.refresh();
      }
      else if (!view && this.hover) {
        if(this.hover.movingSelectable) this.hover.getModel().setDirty();
        this.hover = null;
        this.refresh();
      }
      else if (view && view == this.hover) this.refresh();

      // Show the handles of a room whose connector handle is near the mouse,
      // even from just outside the room, and show that a press will start
      // a connector there.
      let grab = this.findGrabTarget(x, y);
      if(grab || this.grabTarget) this.refresh();
      this.setGrabTarget(grab);
      if(grab) App.mainHTMLCanvas.style.cursor = 'crosshair';

      // Over a bend of the selected connector (or dragging one)?
      const first = App.selection.isSingle() ? App.selection.first() : null;
      if(App.mouseMode == MouseMode.MoveVertex || (first instanceof ConnectorView && first.findVertexHandle(x, y) >= 0)) {
        App.mainHTMLCanvas.style.cursor = 'move';
      }
    }

    // We do different things for different mouse modes.
    switch(App.mouseMode) {
      case MouseMode.Scroll:
        App.centerX = this.scrollOriginX + (e.clientX - this.scrollOffsetX) * App.devicePixelRatio;
        App.centerY = this.scrollOriginY + (e.clientY - this.scrollOffsetY) * App.devicePixelRatio;
        this.refresh(true);
        break; 

      // We are dragging a (set of) boxes.
      case MouseMode.Drag:
        App.selection.get().forEach(view => {
          if(view instanceof BoxView) {
            (view.getModel() as Box).x = Grid.snapNearest(view.oldX - this.dragOriginX + x);
            (view.getModel() as Box).y = Grid.snapNearest(view.oldY - this.dragOriginY + y);
          }
          // Selected connectors move their loose ends along.
          else if(view instanceof ConnectorView) {
            view.drag(x - this.dragOriginX, y - this.dragOriginY);
          }
        });
        this.refresh(true);
        break;

      case MouseMode.Select:
        // Extend the lasso, skipping points closer than a couple of screen
        // pixels to the previous one.
        if(this.lassoPoints) {
          let last = this.lassoPoints[this.lassoPoints.length - 1];
          if(Math.hypot(x - last.x, y - last.y) >= 2 / App.zoom) this.lassoPoints.push({ x, y });
        }
        this.refresh(true);
        break;

      // We are dragging a bend of the selected connector.
      case MouseMode.MoveVertex: {
        const connector = (App.selection.first() as ConnectorView).connector;
        const p = this.snapVertex(connector, this.vertexIndex, x, y);
        connector.moveVertex(this.vertexIndex, p.x, p.y);
        this.refresh(true);
        break;
      }

      // We are resizing a single box.
      case MouseMode.Resize:
        let selectedView = App.selection.first();
        if(selectedView instanceof BoxView) {
          selectedView.resize(this.roomHandle, Grid.snap(x), Grid.snap(y));
          this.refresh(true);
        }
        break;

      // We are manipulating a connector endpoint.
      case MouseMode.Connect:
        let connectorView = App.selection.first() as ConnectorView;
        // Is the mouse near a room's connector handle?
        // Connect the connector to the handle.
        this.connectTarget = this.findConnectTarget(x, y, connectorView.connector);
        if(this.connectTarget) {
          if(this.connectorHandle == ConnectorHandle.Start) {
            connectorView.connector.dockStart = this.connectTarget.view.room;
            connectorView.connector.startDir = this.connectTarget.dir;
          } else {
            connectorView.connector.dockEnd = this.connectTarget.view.room;
            connectorView.connector.endDir = this.connectTarget.dir;
          }
        }
        // Not near a target handle. Just make the line follow
        // the cursor.
        else {
          if(this.connectorHandle == ConnectorHandle.Start) {
            connectorView.connector.dockStart = null;
            connectorView.connector.startX = Grid.snap(x);
            connectorView.connector.startY = Grid.snap(y);
          } else {
            connectorView.connector.dockEnd = null;
            connectorView.connector.endX = Grid.snap(x);
            connectorView.connector.endY = Grid.snap(y);
          }
        }
        this.refresh(true);
        break;
    }
  }

  // Find the room connector handle nearest to (x, y) within the given
  // distance in screen pixels (so it does not shrink when zoomed out, though
  // never smaller than the drawn handle). Optionally skip one handle.
  private findNearestHandle(x: number, y: number, screenDist: number, skipRoom?: Room, skipDir?: Direction): { view: RoomView, dir: Direction } {
    const radius = Math.max(screenDist / App.zoom, Values.DIMEN_CONNECTOR_HANDLE);
    let best: { view: RoomView, dir: Direction, dist: number } = null;
    for(const view of this.views) {
      if(!(view instanceof RoomView)) continue;
      for(const dir of Direction.ALL) {
        if(view.room == skipRoom && dir == skipDir) continue;
        let { x: px, y: py } = view.room.directionToPos(dir, false);
        let dist = Math.hypot(x - px, y - py);
        if(dist <= radius && (!best || dist < best.dist)) best = { view, dir, dist };
      }
    }
    return best ? { view: best.view, dir: best.dir } : null;
  }

  // Find the handle to dock the connector end being dragged to. The handle
  // that the connector's other end is docked to is skipped: a new connector
  // starts on it, and would otherwise immediately snap back onto it.
  private findConnectTarget(x: number, y: number, connector: Connector): { view: RoomView, dir: Direction } {
    const draggingStart = this.connectorHandle == ConnectorHandle.Start;
    return this.findNearestHandle(x, y, Values.DIMEN_CONNECTOR_SNAP,
      draggingStart ? connector.dockEnd : connector.dockStart,
      draggingStart ? connector.endDir : connector.startDir);
  }

  // Find the handle a mouse press at (x, y) would start a new connector from.
  // Only when nothing is selected (a selected room shows resize handles).
  // The room whose handles show because the mouse is near one of them gets
  // redrawn when that changes, or its handles would stay on the map: only
  // dirty views are redrawn, and the mouse may not be over the room itself.
  private setGrabTarget(grab: { view: RoomView, dir: Direction }) {
    const old = this.grabTarget;
    if(old?.view == grab?.view && old?.dir == grab?.dir) return;
    if(old) old.view.getModel().setDirty();
    if(grab) grab.view.getModel().setDirty();
    this.grabTarget = grab;
  }

  private findGrabTarget(x: number, y: number): { view: RoomView, dir: Direction } {
    if(App.mouseMode != MouseMode.None || !App.selection.isEmpty()) return null;
    return this.findNearestHandle(x, y, Values.DIMEN_CONNECTOR_GRAB);
  }

  canvasMouseUp(e: MouseEvent) {
    //
    // MODE: NONE
    // - Do nothing
    //
    // MODE: SELECT
    // - Select all views in selection area. Partially selected views are included. Lines are also included.
    // 
    // MODE: DRAG
    // - End drag view mode. Views stay selected
    //
    // MODE: RESIZE
    // - Go to NONE mode
    // - Room stays selected
    //
    // MODE: CONNECT
    // - Go to NONE mode
    // - New connection stays selected
    // 
    // --------------------------------
    switch(App.mouseMode) {
      // Selection mode. Select all views that lie entirely inside the
      // selection area.
      case MouseMode.Select: {
        if(!this.selectAdds) App.selection.unselectAll();
        let contains: (px: number, py: number) => boolean;
        if(this.lassoPoints) {
          const points = this.lassoPoints;
          contains = (px: number, py: number) => Editor.isPointInPolygon(px, py, points);
        } else {
          const area = new Rect(this.selX, this.selY, this.selX + this.selW, this.selY + this.selH);
          contains = (px: number, py: number) => area.contains(px, py);
        }
        for(let i = 0; i < this.views.length; i++) {
          if(!this.views[i].isSelected() && this.views[i].isEnclosedBy(contains)) {
            App.selection.add([this.views[i]]);
          }
        }
        this.refresh(true);
        break;
      }
    }

    // Check for a connector that has a length of < 5px. 
    // Cancel very short connectors by calling undo.
    if(App.mouseMode == MouseMode.Connect) {
      // Find world coordinates of mouse:
      let { x, y } = this.findMouseCoordinates(e);
      let connectorView = App.selection.first() as ConnectorView;
      // If connector hasn't moved at all, we cancel it.
      if((Math.abs(connectorView.connector.endX - x) < 5) && (Math.abs(connectorView.connector.endY - y) < 5)) {
        App.undo();
      }
    }

    // Ctrl+click on a selected view, without dragging: unselect it.
    if(this.ctrlClickedView) {
      let { x, y } = this.findMouseCoordinates(e);
      // Allow a few screen pixels of wobble during the click.
      const moved = Math.hypot(x - this.dragOriginX, y - this.dragOriginY) > 3 / App.zoom;
      if(App.mouseMode == MouseMode.Drag && !moved) {
        App.selection.remove(this.ctrlClickedView);
        this.refresh(true);
      }
      this.ctrlClickedView = null;
    }

    this.connectTarget = null;
    this.lassoPoints = null;
    App.mainHTMLCanvas.style.cursor = 'default';
    // After panning, return to the mode we were in (e.g. add room), which the
    // tool panel still shows. Everything else ends in NONE mode.
    if(App.mouseMode == MouseMode.Scroll) {
      App.mouseMode = this.modeBeforeScroll;
      this.modeBeforeScroll = MouseMode.None;
    } else {
      App.mouseMode = MouseMode.None;
    }
    Dispatcher.notify(AppEvent.Select, null);
  }

  // The mouse wheel zooms in and out, keeping the point under the mouse in
  // place. Zooming is proportional to how far the wheel turns, so trackpads
  // (and pinching, which browsers report as a wheel with ctrl) zoom smoothly.
  // With Shift held, the wheel pans instead. (Browsers on Windows and Linux
  // turn Shift+wheel into horizontal scrolling, so a mouse wheel then pans
  // sideways; a trackpad pans in any direction.)
  canvasMouseWheel(e: WheelEvent) {
    e.preventDefault();
    // Wheel distances in pixels; some mice report lines or pages instead.
    const unit = e.deltaMode == WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode == WheelEvent.DOM_DELTA_PAGE ? 400 : 1;

    if(e.shiftKey) {
      App.centerX -= e.deltaX * unit * App.devicePixelRatio;
      App.centerY -= e.deltaY * unit * App.devicePixelRatio;
      this.refresh(true);
      return;
    }

    const delta = e.deltaY * unit;
    if(delta == 0) return;

    const oldZoom = App.zoom;
    let zoom = oldZoom * Math.exp(-delta * 0.0015);
    if(zoom >= 10) zoom = 10;
    if(zoom <= 0.1) zoom = 0.1;
    if(zoom == oldZoom) return;

    // Mouse position relative to the canvas center, in CSS pixels, and the
    // world point under it.
    const dpr = App.devicePixelRatio;
    const { x, y } = this.findObjCoordinates(App.mainHTMLCanvas);
    const sx = e.clientX - x - App.mainHTMLCanvas.offsetWidth / 2 / dpr;
    const sy = e.clientY - y - App.mainHTMLCanvas.offsetHeight / 2 / dpr;
    const wx = (sx - App.centerX / dpr) / oldZoom;
    const wy = (sy - App.centerY / dpr) / oldZoom;

    App.zoom = zoom;
    App.centerX = (sx - wx * zoom) * dpr;
    App.centerY = (sy - wy * zoom) * dpr;
    this.updateZoomPercentage();
    this.refresh(true);
  }

  //-----------------------------------------
  //
  //             EDITOR COMMANDS
  //
  //-----------------------------------------

  cmdSelectAll() {
    App.selection.unselectAll();
    App.selection.add(this.views);  
    this.refresh(true);  
  }

  cmdShowPanel() {
    if(App.selection.isSingle()) {
      Dispatcher.notify(AppEvent.More, App.selection.first().getModel());
    }    
  }

  cmdReverseConnector() {
    if(App.selection.isSingle() && App.selection.first() instanceof ConnectorView) {
      let connector = (App.selection.first() as ConnectorView).getModel();
      if(connector.isDoubleDocked()) {
        App.pushUndo();
        connector.reverse();
        this.refresh(true);  
      }
    }    
  }

  cmdToggleDarkness() {
    if(App.selection.isSingle() && App.selection.first() instanceof RoomView) {
      let room = (App.selection.first() as RoomView).getModel();
      App.pushUndo();
      room.dark = !room.dark;
      this.refresh(true);  
    }    
  }

  cmdDelete() {
    if(!App.selection.isEmpty()) {
      App.pushUndo();
      let toDelete: Array<View> = new Array<View>();
      App.selection.get().forEach((view) => { toDelete.push(view); });
      toDelete.forEach((view) => { view.getModel().delete(); });
      Dispatcher.notify(AppEvent.Select, null);
      this.refresh(true);  
    }
  }

  cmdUnselectAll() {
    if(!App.selection.isEmpty()) {
      App.selection.unselectAll();    
      this.refresh(true);  
    }
  }

  cmdToggleOneWay() {
    if(App.selection.isSingle() && App.selection.first() instanceof ConnectorView) {
      let connector = (App.selection.first() as ConnectorView).getModel();
      App.pushUndo();
      connector.oneWay = !connector.oneWay;
      this.refresh(true);  
    }
  }

  cmdNewRoomInDir(dir: Direction) {

    // Only works if a single room is selected.
    if(!App.selection.isSingle() || !(App.selection.first() instanceof RoomView)) return;

    // Get room model.
    let room: Room = (App.selection.first() as RoomView).getModel();

    // Select existing room if there is already a connection in the desired direction.
    let existingRoom = room.findConnectingRoom(dir);
    if (existingRoom) {
      this.selectRoom(existingRoom);
      return;
    }

    this.createRoomConnectedTo(room, dir);
  }

  /**
   * Create a room connected via Up/Down (or similar) connector type.
   * Places the new room wherever it fits among N/NE/NW (Up) or S/SE/SW (Down).
   * Docks on a free half-wind port, preferring the side that matches placement
   * (e.g. NNW/WNW when placing NW) to avoid crossing connectors.
   */
  cmdNewRoomInType(type: ConnectorType) {
    if(!App.selection.isSingle() || !(App.selection.first() instanceof RoomView)) return;

    let room: Room = (App.selection.first() as RoomView).getModel();

    let existingRoom = room.findConnectingRoomByType(type);
    if (existingRoom) {
      this.selectRoom(existingRoom);
      return;
    }

    let placementDirs = type === ConnectorType.Up
      ? [Direction.N, Direction.NE, Direction.NW]
      : [Direction.S, Direction.SE, Direction.SW];

    let placeDir = placementDirs[0];
    let offset = true;
    for (let candidate of placementDirs) {
      if (!room.findConnectingRoom(candidate)) {
        placeDir = candidate;
        offset = false;
        break;
      }
    }

    // Prefer dock ports on the same side as placement to avoid crossing connectors.
    let dockDirs: Direction[];
    switch (placeDir) {
      case Direction.NE:
        dockDirs = [Direction.NNE, Direction.ENE, Direction.NNW, Direction.WNW];
        break;
      case Direction.NW:
        dockDirs = [Direction.NNW, Direction.WNW, Direction.NNE, Direction.ENE];
        break;
      case Direction.SE:
        dockDirs = [Direction.SSE, Direction.ESE, Direction.SSW, Direction.WSW];
        break;
      case Direction.SW:
        dockDirs = [Direction.SSW, Direction.WSW, Direction.SSE, Direction.ESE];
        break;
      case Direction.S:
        dockDirs = [Direction.SSE, Direction.SSW, Direction.ESE, Direction.WSW];
        break;
      default: // N / Up
        dockDirs = [Direction.NNE, Direction.NNW, Direction.ENE, Direction.WNW];
        break;
    }

    let dockDir = dockDirs[0];
    for (let candidate of dockDirs) {
      if (!room.findConnectingRoom(candidate)) {
        dockDir = candidate;
        break;
      }
    }

    let endType = type === ConnectorType.Up ? ConnectorType.Down
      : type === ConnectorType.Down ? ConnectorType.Up
      : type === ConnectorType.In ? ConnectorType.Out
      : type === ConnectorType.Out ? ConnectorType.In
      : ConnectorType.Default;

    this.createRoomConnectedTo(room, placeDir, type, endType, offset, dockDir);
  }

  private selectRoom(room: Room) {
    let view = this.views.find(view => view.getModel() === room);
    if (view) {
      App.selection.unselectAll();
      App.selection.add([view]);
      view.select();
    }
  }

  private createRoomConnectedTo(
    room: Room,
    placeDir: Direction,
    startType: ConnectorType = ConnectorType.Default,
    endType: ConnectorType = ConnectorType.Default,
    offset = false,
    dockDir?: Direction
  ) {
    App.pushUndo();

    // Create new room in the specified direction.
    let newRoom = new Room(App.map.settings);
    App.map.add(newRoom);
    let {x: dx, y: dy} = Direction.toVector(placeDir);
    // Leave a whole number of grid cells between the rooms, so they stay on
    // the grid: at least two, and at least 64px, so that a fine grid does not
    // put the rooms too close for a readable connector.
    let grid = App.map.settings.grid.size;
    let gap = Math.max(2, Math.ceil(64 / grid)) * grid;
    newRoom.x = room.x + room.width / 2 + dx*room.width + gap * dx - newRoom.width/2;
    newRoom.y = room.y + room.height / 2 + dy*room.height + gap * dy - newRoom.height/2;
    if (offset) {
      newRoom.x += App.map.settings.grid.size;
    }

    // Add new room view to editor.
    let newRoomView = ViewFactory.create(newRoom);
    this.views.push(newRoomView);

    // Create connector.
    let startDir = dockDir !== undefined ? dockDir : placeDir;
    let newConnector = new Connector(App.map.settings);
    App.map.add(newConnector);
    newConnector.dockStart = room;
    newConnector.dockEnd = newRoom;
    newConnector.startDir = startDir;
    newConnector.endDir = Direction.opposite(startDir);
    newConnector.startType = startType;
    newConnector.endType = endType;

    // Add new connector view to editor.
    this.views.push(ViewFactory.create(newConnector));
    let id = 1;
    App.map.elements.forEach((elem) => elem.id = id++);

    // Select the new room and open its panel.
    App.selection.unselectAll();
    App.selection.add([newRoomView]);
    newRoomView.select();
    Dispatcher.notify(AppEvent.More, newRoom);

    this.refresh();
  }

  // 
  // Move the canvas center by (dx, dy)
  moveCenter(dx: number, dy: number) {
    App.centerX += (dx * App.map.settings.grid.size * App.devicePixelRatio);
    App.centerY += (dy * App.map.settings.grid.size * App.devicePixelRatio);
    this.refresh(true);
  }

  cmdCopySelection() {
    // Clear the copy list.
    this.copy.length = 0;

    // For each non-connector in the selection, create a clone and store it in
    // the copy list.
    // Positions are stored relative to the first element in the copy list,
    // so that cmdPaste can place the group with that element at the mouse
    // cursor (both are in world coordinates).
    let hasOffset = false;
    let offsetX = 0;
    let offsetY = 0;
    App.selection.get().forEach((view) => {
      if(!(view instanceof ConnectorView)) {
        let box:Box = <Box> view.getModel().clone();
        this.copy.push(box);
        if(!hasOffset) {
          hasOffset = true;
          offsetX = box.x;
          offsetY = box.y;
        }
        box.x = box.x - offsetX;
        box.y = box.y - offsetY;
      }
    });

    // For each connector in the selection,
    App.selection.get().forEach((view) => {
      if(view instanceof ConnectorView) {
        let connector = view.getModel();
        // Check that the connector is connected at both ends to room that
        // are in the copy list. Otherwise, ignore the connector.
        let dockStartIdx: number = -1;
        let dockEndIdx: number = -1;
        let roomIdx = 0;
        for(let i = 0; i < App.selection.size(); i++) {
          if(App.selection.get()[i] instanceof RoomView) {
            let roomView = App.selection.get()[i];
            if(connector.dockStart == roomView.getModel()) dockStartIdx = roomIdx;
            if(connector.dockEnd == roomView.getModel()) dockEndIdx = roomIdx;
            roomIdx++;
          }
        }
        // If the connector is docked to rooms inside the copy list at both ends,
        // clone it and store it in the copy list, pointing its connections to the
        // new room clones in the copy list.
        if(dockStartIdx >= 0 && dockEndIdx >= 0) {
          let newConnector: Connector = <Connector> connector.clone();
          newConnector.dockStart = <Room> this.copy[dockStartIdx];
          newConnector.dockEnd = <Room> this.copy[dockEndIdx];
          // Bends are stored relative to the first element, as boxes are.
          newConnector.vertices.forEach((v, i) => newConnector.moveVertex(i, v.x - offsetX, v.y - offsetY));
          this.copy.push(newConnector);
        }
      }
    });    
  }

  cmdPaste() {
    App.pushUndo();

    // Clear the current selection. The copied elements will be the new selection.
    App.selection.unselectAll();

    let viewCount = this.views.length;

    // For each non-connector in the copy list:
    this.copy.forEach((model) => {
      if(!(model instanceof Connector)) {
        // Clone the model and add it to the map:
        let newModel: Model = model.clone();
        (newModel as Box).x += Grid.snap(this.mouseX);
        (newModel as Box).y += Grid.snap(this.mouseY);
        App.map.add(newModel);
        // Create a view and add it to the selection:
        let view: View = ViewFactory.create(newModel);
        this.views.push(view);
        App.selection.add([view]);
      }
    });

    // For each connector in the copy list:
    this.copy.forEach((model) => {
      if(model instanceof Connector) {
        let connector: Connector = model;
        // For each end, find the index of the Room it is connected to in the copy list.
        let dockStartIdx: number = 0;
        let dockEndIdx: number = 0;
        let roomIdx = 0;
        for(let i = 0; i < this.copy.length; i++) {
          if(!(this.copy[i] instanceof Room)) continue;
          if(connector.dockStart == this.copy[i]) dockStartIdx = viewCount + roomIdx;
          if(connector.dockEnd == this.copy[i]) dockEndIdx = viewCount + roomIdx;
          roomIdx++;
        }
        // Actually copy the connector, and connect it to the copied rooms.
        let newConnector: Connector = <Connector> connector.clone();
        App.map.add(newConnector);
        newConnector.dockStart = <Room> this.views[dockStartIdx].getModel();
        newConnector.dockEnd = <Room> this.views[dockEndIdx].getModel();
        newConnector.vertices.forEach((v, i) => newConnector.moveVertex(i, v.x + Grid.snap(this.mouseX), v.y + Grid.snap(this.mouseY)));
        // Create a view and add it to the selection:
        let view: ConnectorView = <ConnectorView> ViewFactory.create(newConnector);
        this.views.push(view);
        App.selection.add([view]);
      }
    });
    this.refresh(true);
  }  

  // Zoom = 1 is the standard zoom level.
  // Under 1, zoom is multiplied by a fraction (zoomFraction)
  // Above 1, zoom is increased by an addition (zoomAdditive)
  // This seems to give the smoothest result without giant steps
  // at higher/lower zoom levels.  

  updateZoomPercentage() {
    this.ctrlZoom.value = Math.floor(App.zoom * 100) + '%';
  }

  setupStatusTooltip(id: string, text: string) {
    const elem = document.getElementById(id);
    if (!elem) return;
    elem.removeAttribute('title'); // Remove native tooltip
    elem.addEventListener('mouseenter', () => showTooltip(elem, text, 'above'));
    elem.addEventListener('mouseleave', () => hideTooltip());
  }

  cmdZoom() {
    let zoomStr = this.ctrlZoom.value;
    // Remove percentage sign if present
    zoomStr.replace('%', ' ');
    // Convert to number. Ignore result on failure.
    let zoomPercentage = parseFloat(zoomStr);
    if(!isNaN(zoomPercentage)) {
      let oldZoom = App.zoom;
      // Set zoom level (clamp range)
      App.zoom = zoomPercentage / 100;
      if(App.zoom >= 10) App.zoom = 10;
      if(App.zoom <= 0.1) App.zoom = 0.1;
      // Adjust center to keep the same world point at view center
      App.centerX = App.centerX * App.zoom / oldZoom;
      App.centerY = App.centerY * App.zoom / oldZoom;
    }
    // Place new zoom percentage in control.
    this.updateZoomPercentage();
    this.refresh(true);
  }

  cmdZoomIn() {
    let oldZoom = App.zoom;
    if(App.zoom < 1) {
      App.zoom = App.zoom * Values.ZOOM_FRACTION;
    } else {
      App.zoom += Values.ZOOM_ADDITIVE;
    }
    // Clamp zoom level
    if(App.zoom >= 10) App.zoom = 10;
    if(App.zoom <= 0.1) App.zoom = 0.1;
    // Adjust center to keep the same world point at view center
    App.centerX = App.centerX * App.zoom / oldZoom;
    App.centerY = App.centerY * App.zoom / oldZoom;
    this.updateZoomPercentage();
    this.refresh(true);
  }

  cmdZoomOut() {
    let oldZoom = App.zoom;
    if(App.zoom <= 1) {
      App.zoom = App.zoom / Values.ZOOM_FRACTION;
    } else {
      App.zoom -= Values.ZOOM_ADDITIVE;
    }
    // Clamp zoom level
    if(App.zoom >= 10) App.zoom = 10;
    if(App.zoom <= 0.1) App.zoom = 0.1;
    // Adjust center to keep the same world point at view center
    App.centerX = App.centerX * App.zoom / oldZoom;
    App.centerY = App.centerY * App.zoom / oldZoom;
    this.updateZoomPercentage();
    this.refresh(true);
  }

  cmdZoomNormal() {
    let oldZoom = App.zoom;
    App.zoom = 1;
    // Adjust center to keep the same world point at view center
    App.centerX = App.centerX * App.zoom / oldZoom;
    App.centerY = App.centerY * App.zoom / oldZoom;
    this.updateZoomPercentage();
    this.refresh(true);
  }

  //
  // Room search (status bar)
  //

  private setupSearch() {
    this.ctrlSearch = <HTMLInputElement> document.getElementById('control-search');
    this.ctrlSearchCount = document.getElementById('control-search-count');

    this.ctrlSearch.addEventListener('keydown', (e: KeyboardEvent) => {
      if(e.key === 'Enter') {
        e.preventDefault();
        this.cmdSearch();
      } else if(e.key === 'Escape') {
        e.preventDefault();
        this.ctrlSearch.blur();
        App.mainHTMLCanvas.focus();
      }
    });
    // A changed query starts over at the first match.
    this.ctrlSearch.addEventListener('input', () => {
      this.lastSearchRoom = null;
      this.ctrlSearchCount.textContent = '';
    });
    // The animation class must be removed so that it can play again.
    this.ctrlSearch.parentElement.addEventListener('animationend', () => {
      this.ctrlSearch.parentElement.classList.remove('no-match');
    });
    document.getElementById('control-search-button').addEventListener('click', () => { this.cmdSearch(); });
    this.setupStatusTooltip('control-search-button', 'Find room (Ctrl/⌘+F)');

    // Ctrl+F focuses the search box from anywhere in the app.
    document.addEventListener('keydown', (e: KeyboardEvent) => {
      if((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        this.ctrlSearch.focus();
        this.ctrlSearch.select();
      }
    });
  }

  // Lowercase and strip diacritics, so that "cafe" finds "Café".
  private normalizeSearchText(str: string): string {
    return (str ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  // Find the next room whose name or subtitle contains the search query,
  // then select it and pan it into the center of the view. Repeated
  // searches cycle through all matches in reading order
  // (top to bottom, left to right).
  cmdSearch() {
    const query = this.normalizeSearchText(this.ctrlSearch.value.trim());
    if(query === '') return;

    const matches = App.map.rooms
      .filter(room =>
        this.normalizeSearchText(room.name).includes(query) ||
        this.normalizeSearchText(room.subtitle).includes(query))
      .sort((a, b) => (a.y - b.y) || (a.x - b.x));

    if(matches.length === 0) {
      this.lastSearchRoom = null;
      this.ctrlSearchCount.textContent = '';
      // Restart the flash animation, even if it is still playing.
      const field = this.ctrlSearch.parentElement;
      field.classList.remove('no-match');
      void field.offsetWidth;
      field.classList.add('no-match');
      return;
    }

    // Continue after the previous match. If that room no longer matches
    // (or no longer exists), indexOf returns -1 and we start at the first.
    const index = (matches.indexOf(this.lastSearchRoom) + 1) % matches.length;
    const room = matches[index];
    this.lastSearchRoom = room;
    this.ctrlSearchCount.textContent = `${index + 1}/${matches.length}`;

    this.selectRoom(room);
    this.centerOn(room.x + room.width / 2, room.y + room.height / 2);
  }

  //
  // Validation mode (status bar button, or V)
  //

  private setupValidation() {
    this.validationPanel = document.getElementById('validation-panel');
    document.getElementById('control-validate').addEventListener('click', () => { this.cmdToggleValidation(); });
    this.setupStatusTooltip('control-validate', 'Validate map (V)');
    this.validationPanel.querySelector('.validation-close').addEventListener('click', () => { this.cmdToggleValidation(); });
  }

  cmdToggleValidation() {
    this.validationMode = !this.validationMode;
    document.getElementById('control-validate').classList.toggle('active', this.validationMode);
    this.validationPanel.classList.toggle('visible', this.validationMode);
    this.validationIssuesKey = null;
    this.refresh(true);
  }

  // Show the problems found (App.validation) in the validation panel.
  // The list is only rebuilt when the problems change.
  private updateValidationPanel() {
    const issues = App.validation.issues;
    const key = issues.map((issue) => issue.text).join('\n');
    if(key === this.validationIssuesKey) return;
    this.validationIssuesKey = key;

    const title = this.validationPanel.querySelector('.validation-title');
    title.textContent = issues.length == 0 ? 'No problems found'
      : issues.length == 1 ? '1 problem' : `${issues.length} problems`;

    const list = this.validationPanel.querySelector('.validation-list');
    list.innerHTML = '';
    issues.forEach((issue) => {
      const item = document.createElement('li');
      item.textContent = issue.text;
      item.addEventListener('click', () => { this.showModel(issue.model); });
      list.appendChild(item);
    });
  }

  // Select a model and pan it into the center of the view.
  private showModel(model: Model) {
    const view = this.views.find((v) => v.getModel() === model);
    if(!view) return;
    App.selection.unselectAll();
    App.selection.add([view]);
    view.select();
    if(model instanceof Connector) {
      const b = connectorBounds(model);
      this.centerOn((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
    } else if(model instanceof Box) {
      this.centerOn(model.x + model.width / 2, model.y + model.height / 2);
    }
    App.mainHTMLCanvas.focus();
  }

  // Pan so that world coordinates (x, y) are at the center of the view,
  // keeping the current zoom level.
  private centerOn(x: number, y: number) {
    App.centerX = -x * App.zoom * App.devicePixelRatio;
    App.centerY = -y * App.zoom * App.devicePixelRatio;
    this.refresh(true);
  }

  // Pan (and if need be, zoom out) so that the whole map is in view. The
  // view is centered on the map's contents; it zooms out only as far as
  // needed to fit them, and never zooms in beyond 100%. An empty map gets
  // the origin at 100%.
  cmdFitView() {
    const content = this.getContentBounds();
    if(!content) {
      App.zoom = 1;
      this.updateZoomPercentage();
      this.cmdCenterView();
      return;
    }
    const dpr = App.devicePixelRatio;
    const viewWidth = App.mainHTMLCanvas.offsetWidth / dpr;
    const viewHeight = App.mainHTMLCanvas.offsetHeight / dpr;
    const width = content.maxX - content.minX;
    const height = content.maxY - content.minY;
    let zoom = 1;
    if(viewWidth > 0 && viewHeight > 0 && width > 0 && height > 0) {
      zoom = Math.min(1, viewWidth / width, viewHeight / height);
    }
    App.zoom = Math.max(0.1, zoom);
    this.updateZoomPercentage();
    this.centerOn((content.minX + content.maxX) / 2, (content.minY + content.maxY) / 2);
  }

  cmdCenterView() {
    App.centerX = 0;
    App.centerY = 0;
    this.refresh(true);
  }  
  
  cmdAddRoom() {
    App.pushUndo();
    let room = new Room(App.map.settings);
    App.map.add(room);
    room.x = Grid.snap(this.mouseX);
    room.y = Grid.snap(this.mouseY);
    this.views.push(ViewFactory.create(room));

    if(this.roomsPlaced == 0) {
      IdGuide.guide("Room details", "You've placed your first room. You can edit its <b>details</b> by clicking it once (toolbar at the top of the map) or double-clicking it (room details panel).");
    }
    if(this.roomsPlaced == 1) {
      IdGuide.guide("Connecting rooms", "Now that you've placed multiple rooms, you can create <b>connections</b> between them. Select a source room and create a connection to a target room by dragging a line from the little connector circles.");
    }
    this.roomsPlaced++;
    this.refresh();
  }

  cmdAddNote() {
    App.pushUndo();
    let note = new Note(App.map.settings);
    App.map.add(note);
    note.x = Grid.snap(this.mouseX);
    note.y = Grid.snap(this.mouseY);
    this.views.push(ViewFactory.create(note));
    this.refresh();
  }

  cmdAddBlock() {
    App.pushUndo();
    let block = new Block(App.map.settings);
    App.map.add(block);
    block.x = Grid.snap(this.mouseX);
    block.y = Grid.snap(this.mouseY);
    this.views.push(ViewFactory.create(block));
    this.refresh();
  }

  //
  // Calculate the bounding box of all map content in world coordinates.
  // Returns { minX, minY, maxX, maxY } or null if no content.
  //
  private getContentBounds(): { minX: number, minY: number, maxX: number, maxY: number } | null {
    if (this.views.length === 0) return null;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let hasContent = false;

    this.views.forEach((view: View) => {
      if (view instanceof BoxView) {
        const box: Box = view.getModel();
        hasContent = true;
        if (box.x < minX) minX = box.x;
        if (box.y < minY) minY = box.y;
        if (box.x + box.width > maxX) maxX = box.x + box.width;
        if (box.y + box.height > maxY) maxY = box.y + box.height;
      } else if (view instanceof ConnectorView) {
        const connector = view.getModel() as Connector;
        hasContent = true;
        // Include connector endpoints
        const startX = connector.dockStart ? connector.dockStart.x + connector.dockStart.width / 2 : connector.startX;
        const startY = connector.dockStart ? connector.dockStart.y + connector.dockStart.height / 2 : connector.startY;
        const endX = connector.dockEnd ? connector.dockEnd.x + connector.dockEnd.width / 2 : connector.endX;
        const endY = connector.dockEnd ? connector.dockEnd.y + connector.dockEnd.height / 2 : connector.endY;
        if (startX < minX) minX = startX;
        if (startY < minY) minY = startY;
        if (endX > maxX) maxX = endX;
        if (endY > maxY) maxY = endY;
        if (startX > maxX) maxX = startX;
        if (startY > maxY) maxY = startY;
        if (endX < minX) minX = endX;
        if (endY < minY) minY = endY;
      }
    });

    if (!hasContent) return null;

    // Add some padding around content
    const padding = 50;
    return {
      minX: minX - padding,
      minY: minY - padding,
      maxX: maxX + padding,
      maxY: maxY + padding
    };
  }

  //
  // Calculate the viewport bounds in world coordinates.
  //
  private getViewportBounds(): { minX: number, minY: number, maxX: number, maxY: number } {
    const dpr = App.devicePixelRatio;
    const canvasWidth = App.mainHTMLCanvas.offsetWidth / dpr;
    const canvasHeight = App.mainHTMLCanvas.offsetHeight / dpr;
    const centerX = App.centerX / dpr;
    const centerY = App.centerY / dpr;

    return {
      minX: (-canvasWidth / 2 - centerX) / App.zoom,
      minY: (-canvasHeight / 2 - centerY) / App.zoom,
      maxX: (canvasWidth / 2 - centerX) / App.zoom,
      maxY: (canvasHeight / 2 - centerY) / App.zoom
    };
  }

  //
  // Update scrollbar visibility and thumb positions based on content and viewport.
  //
  private updateScrollbars() {
    const content = this.getContentBounds();
    const viewport = this.getViewportBounds();

    if (!content) {
      // No content, hide scrollbars
      this.scrollbarH.classList.remove('visible');
      this.scrollbarV.classList.remove('visible');
      return;
    }

    // Calculate total scrollable area (union of content and viewport)
    const totalMinX = Math.min(content.minX, viewport.minX);
    const totalMinY = Math.min(content.minY, viewport.minY);
    const totalMaxX = Math.max(content.maxX, viewport.maxX);
    const totalMaxY = Math.max(content.maxY, viewport.maxY);
    const totalWidth = totalMaxX - totalMinX;
    const totalHeight = totalMaxY - totalMinY;

    const viewportWidth = viewport.maxX - viewport.minX;
    const viewportHeight = viewport.maxY - viewport.minY;

    // Determine if scrollbars are needed
    const needHorizontal = content.minX < viewport.minX || content.maxX > viewport.maxX;
    const needVertical = content.minY < viewport.minY || content.maxY > viewport.maxY;

    // Update horizontal scrollbar
    if (needHorizontal) {
      this.scrollbarH.classList.add('visible');
      const trackWidth = this.scrollbarH.offsetWidth;
      const thumbWidth = Math.max(30, (viewportWidth / totalWidth) * trackWidth);
      const thumbLeft = ((viewport.minX - totalMinX) / totalWidth) * trackWidth;

      this.scrollbarThumbH.style.width = thumbWidth + 'px';
      this.scrollbarThumbH.style.left = Math.max(0, Math.min(trackWidth - thumbWidth, thumbLeft)) + 'px';
    } else {
      this.scrollbarH.classList.remove('visible');
    }

    // Update vertical scrollbar
    if (needVertical) {
      this.scrollbarV.classList.add('visible');
      const trackHeight = this.scrollbarV.offsetHeight;
      const thumbHeight = Math.max(30, (viewportHeight / totalHeight) * trackHeight);
      const thumbTop = ((viewport.minY - totalMinY) / totalHeight) * trackHeight;

      this.scrollbarThumbV.style.height = thumbHeight + 'px';
      this.scrollbarThumbV.style.top = Math.max(0, Math.min(trackHeight - thumbHeight, thumbTop)) + 'px';
    } else {
      this.scrollbarV.classList.remove('visible');
    }
  }

  //
  // Set up scrollbar event handlers.
  //
  private setupScrollbars() {
    // Horizontal scrollbar thumb drag
    this.scrollbarThumbH.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault();
      this.scrollbarDragging = 'h';
      this.scrollbarDragStart = e.clientX;
      this.scrollbarDragOrigin = App.centerX;
      this.scrollbarThumbH.classList.add('dragging');
    });

    // Vertical scrollbar thumb drag
    this.scrollbarThumbV.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault();
      this.scrollbarDragging = 'v';
      this.scrollbarDragStart = e.clientY;
      this.scrollbarDragOrigin = App.centerY;
      this.scrollbarThumbV.classList.add('dragging');
    });

    // Global mouse move for scrollbar dragging
    document.addEventListener('mousemove', (e: MouseEvent) => {
      if (!this.scrollbarDragging) return;

      const content = this.getContentBounds();
      const viewport = this.getViewportBounds();
      if (!content) return;

      const totalMinX = Math.min(content.minX, viewport.minX);
      const totalMinY = Math.min(content.minY, viewport.minY);
      const totalMaxX = Math.max(content.maxX, viewport.maxX);
      const totalMaxY = Math.max(content.maxY, viewport.maxY);
      const totalWidth = totalMaxX - totalMinX;
      const totalHeight = totalMaxY - totalMinY;

      if (this.scrollbarDragging === 'h') {
        const trackWidth = this.scrollbarH.offsetWidth;
        const deltaPixels = e.clientX - this.scrollbarDragStart;
        const deltaWorld = (deltaPixels / trackWidth) * totalWidth * App.zoom * App.devicePixelRatio;
        App.centerX = this.scrollbarDragOrigin - deltaWorld;
        this.refresh(true);
      } else if (this.scrollbarDragging === 'v') {
        const trackHeight = this.scrollbarV.offsetHeight;
        const deltaPixels = e.clientY - this.scrollbarDragStart;
        const deltaWorld = (deltaPixels / trackHeight) * totalHeight * App.zoom * App.devicePixelRatio;
        App.centerY = this.scrollbarDragOrigin - deltaWorld;
        this.refresh(true);
      }
    });

    // Global mouse up to end scrollbar dragging
    document.addEventListener('mouseup', () => {
      if (this.scrollbarDragging) {
        this.scrollbarThumbH.classList.remove('dragging');
        this.scrollbarThumbV.classList.remove('dragging');
        this.scrollbarDragging = null;
      }
    });

    // Track click to jump to position
    this.scrollbarH.addEventListener('click', (e: MouseEvent) => {
      if (e.target === this.scrollbarThumbH) return; // Don't handle thumb clicks

      const content = this.getContentBounds();
      if (!content) return;

      const viewport = this.getViewportBounds();
      const totalMinX = Math.min(content.minX, viewport.minX);
      const totalMaxX = Math.max(content.maxX, viewport.maxX);
      const totalWidth = totalMaxX - totalMinX;

      const rect = this.scrollbarH.getBoundingClientRect();
      const clickRatio = (e.clientX - rect.left) / rect.width;
      const targetWorldX = totalMinX + clickRatio * totalWidth;

      // Center the viewport on the clicked position
      const viewportWidth = viewport.maxX - viewport.minX;
      const newViewportMinX = targetWorldX - viewportWidth / 2;
      App.centerX = -newViewportMinX * App.zoom * App.devicePixelRatio - App.mainHTMLCanvas.offsetWidth / 2;
      this.refresh(true);
    });

    this.scrollbarV.addEventListener('click', (e: MouseEvent) => {
      if (e.target === this.scrollbarThumbV) return; // Don't handle thumb clicks

      const content = this.getContentBounds();
      if (!content) return;

      const viewport = this.getViewportBounds();
      const totalMinY = Math.min(content.minY, viewport.minY);
      const totalMaxY = Math.max(content.maxY, viewport.maxY);
      const totalHeight = totalMaxY - totalMinY;

      const rect = this.scrollbarV.getBoundingClientRect();
      const clickRatio = (e.clientY - rect.top) / rect.height;
      const targetWorldY = totalMinY + clickRatio * totalHeight;

      // Center the viewport on the clicked position
      const viewportHeight = viewport.maxY - viewport.minY;
      const newViewportMinY = targetWorldY - viewportHeight / 2;
      App.centerY = -newViewportMinY * App.zoom * App.devicePixelRatio - App.mainHTMLCanvas.offsetHeight / 2;
      this.refresh(true);
    });
  }
}
